/** Reads a file in chunks, from the user or from the web, and unpacks it when it is compressed. */
import type { OpenSource, SourceOptions } from "../loading-types.js";
import { TooLarge } from "./too-large.js";
import type { Web } from "./web.js";

type Bytes = Uint8Array<ArrayBuffer>;

/** As many bytes as it takes to know what a file is. */
const START = 4;

/** Safari cannot go through a stream with `for await`. */
async function* chunksOf(
  stream: ReadableStream<Bytes>,
  signal: AbortSignal,
): AsyncGenerator<Bytes, void, undefined> {
  const reader = stream.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        return;
      }
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** The first chunks as one that has at least `length` bytes, if there are so many. */
async function startOf(
  chunks: AsyncGenerator<Bytes, void, undefined>,
  length: number,
): Promise<Bytes> {
  let start = new Uint8Array(0);
  while (start.length < length) {
    const { done, value } = await chunks.next();
    if (done === true) {
      break;
    }
    const joined = new Uint8Array(start.length + value.length);
    joined.set(start);
    joined.set(value, start.length);
    start = joined;
  }
  return start;
}

/** Whether these are the first bytes of what gzip makes. Names can be wrong. */
const isGzip = (start: Bytes): boolean => start[0] === 0x1f && start[1] === 0x8b;

/**
 * Whether a file is a zip, which {@link openSource} does not unpack. Names can be wrong.
 *
 * @param start - The first bytes of the file, as `openSource` gives them.
 */
export const isZip = (start: Uint8Array): boolean =>
  [0x50, 0x4b, 3, 4].every((byte, index) => start[index] === byte);

async function* unpacked(
  chunks: AsyncGenerator<Bytes, void, undefined>,
  signal: AbortSignal,
): AsyncGenerator<Bytes, void, undefined> {
  const packed = new ReadableStream<Bytes>({
    pull: async (controller) => {
      const { done, value } = await chunks.next();
      if (done === true) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel: async () => {
      await chunks.return();
    },
  });
  try {
    yield* chunksOf(packed.pipeThrough(new DecompressionStream("gzip")), signal);
  } catch (error) {
    signal.throwIfAborted();
    throw new Error("The file cannot be unpacked. It may be broken, or cut off", { cause: error });
  }
}

async function* counted(
  first: Bytes,
  others: AsyncGenerator<Bytes, void, undefined>,
  onBytes: (count: number) => void,
): AsyncGenerator<Bytes, void, undefined> {
  try {
    onBytes(first.length);
    yield first;
    for await (const chunk of others) {
      onBytes(chunk.length);
      yield chunk;
    }
  } finally {
    await others.return();
  }
}

async function* limited(
  chunks: AsyncGenerator<Bytes, void, undefined>,
  maxBytes: number,
): AsyncGenerator<Bytes, void, undefined> {
  let bytes = 0;
  for await (const chunk of chunks) {
    bytes += chunk.length;
    if (bytes > maxBytes) {
      throw new TooLarge(maxBytes);
    }
    yield chunk;
  }
}

/** The stream of a file, how many bytes it has, and what the server said about it. */
async function streamOf(
  data: string | Blob,
  web: Web,
  { signal, isAgain = false }: SourceOptions,
): Promise<
  Pick<OpenSource, "headers" | "total"> & { readonly stream: ReadableStream<Bytes> | null }
> {
  if (typeof data !== "string") {
    return { stream: data.stream(), total: data.size, headers: undefined };
  }
  const { body, headers } = await web.get(data, signal, { isAgain });
  // The length is that of what is sent, which is not what arrives here when the server packs it.
  const length = headers.get("Content-Encoding") ? null : headers.get("Content-Length");
  return { stream: body, total: length === null ? undefined : Number(length), headers };
}

/**
 * Opens a file, and unpacks it when it is compressed with gzip. Its errors have messages for people.
 *
 * @param data - The file, or its address.
 * @param web - Loads it from its address.
 * @param options - How large it can be, and who is told how much arrived.
 * @returns What the file is, and its bytes in chunks, which are only loaded while they are read.
 */
export async function openSource(
  data: string | Blob,
  web: Web,
  options: SourceOptions,
): Promise<OpenSource> {
  const { maxBytes = Number.POSITIVE_INFINITY, onBytes = () => {}, signal } = options;
  const { stream, total, headers } = await streamOf(data, web, options);
  const all = stream === null ? undefined : chunksOf(stream, signal);
  const start = all === undefined ? undefined : await startOf(all, START);
  if (all === undefined || start === undefined || start.length === 0) {
    throw new Error("The file is empty");
  }
  const packed = counted(start, all, onBytes);
  const chunks = limited(isGzip(start) ? unpacked(packed, signal) : packed, maxBytes);
  return { total, start, headers, chunks };
}

/** All chunks of a file in one piece. */
export async function bytesOf(chunks: AsyncIterable<Uint8Array>): Promise<Bytes> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of chunks) {
    parts.push(chunk);
    length += chunk.length;
  }
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return bytes;
}
