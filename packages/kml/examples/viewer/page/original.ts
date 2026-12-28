/** Gets a file as it is where it came from, to be saved. */
import { throughProxy } from "./proxy-field.js";

/** A file of the user, or the address of one. */
export interface KmlSource {
  readonly title: string;
  readonly data: File | string;
  /** How many bytes there are, for a server that does not say so. */
  readonly bytes?: number;
}

/** A name for a file that was given another one here, such as `census-blocks-of-new-york.kml`. */
export function fileNameOf(title: string, isKmz: boolean): string {
  const plain = title
    .replace(/\.km[lz]$/i, "")
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036F'’]/g, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-+|-+$/g, "");
  return `${plain || "file"}.${isKmz ? "kmz" : "kml"}`;
}

export async function originalOf(
  { title, data }: KmlSource,
  proxy: string | undefined,
  onProgress: (bytes: number, total: number | undefined) => void,
  signal: AbortSignal,
): Promise<{ readonly name: string; readonly file: Blob }> {
  if (typeof data !== "string") {
    return { name: data.name, file: data };
  }
  const { ok, status, body, headers } = await fetch(throughProxy(proxy, data), { signal });
  if (!ok || body === null) {
    throw new Error(`The download failed with status ${status}`);
  }
  // The length is that of what is sent, which is less than what arrives when it is compressed.
  const length = headers.get("Content-Encoding") ? null : headers.get("Content-Length");
  let bytes = 0;
  const counted = body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform: (chunk, controller) => {
        bytes += chunk.length;
        onProgress(bytes, length === null ? undefined : Number(length));
        controller.enqueue(chunk);
      },
    }),
    { signal },
  );
  // The browser can keep a large blob on the disk.
  const file = await new Response(counted).blob();
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isKmz = [0x50, 0x4b, 3, 4].every((byte, index) => start[index] === byte);
  return { name: fileNameOf(title, isKmz), file };
}
