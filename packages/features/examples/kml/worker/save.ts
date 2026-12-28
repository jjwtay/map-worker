/** Gives a file as it is where it came from, to be saved. */
import type { KmlSource } from "../contract.js";
import { isZip, openStream } from "./source.js";
import type { Web } from "./web.js";

/** A name for a file that was given another one here, such as `census-blocks-of-new-york.kml`. */
export function fileNameOf(name: string, isKmz: boolean): string {
  const plain = name
    .replace(/\.km[lz]$/i, "")
    .normalize("NFKD")
    .replaceAll(/[\u0300-\u036F'’]/g, "")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, "-")
    .replaceAll(/^-+|-+$/g, "");
  return `${plain || "file"}.${isKmz ? "kmz" : "kml"}`;
}

export async function originalOf(
  source: KmlSource,
  web: Web,
  onProgress: (bytes: number, total: number | undefined) => void,
  signal: AbortSignal,
): Promise<{ readonly name: string; readonly file: Blob }> {
  if (typeof source.from !== "string") {
    return { name: source.from.name, file: source.from };
  }
  const { stream, total } = await openStream(source, web, signal);
  let bytes = 0;
  const counted = stream.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform: (chunk, controller) => {
        bytes += chunk.length;
        onProgress(bytes, total);
        controller.enqueue(chunk);
      },
    }),
    { signal },
  );
  // The browser can keep a large blob on the disk.
  const file = await new Response(counted).blob();
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  return { name: fileNameOf(source.name, isZip(start)), file };
}
