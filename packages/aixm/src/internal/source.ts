/** Reads a file in chunks, from the user or from the web, and unpacks it when it is compressed. */
import type { AixmFile } from "../types.js";
import type { Web } from "./web.js";

type Bytes = Uint8Array<ArrayBuffer>;

export interface SourceOptions {
  /** The most bytes that the file can have, unpacked. */
  readonly maxBytes: number;
  /** Is told how many more bytes arrived, as they are in the file. */
  readonly onBytes: (count: number) => void;
  readonly signal: AbortSignal;
}

export interface OpenSource {
  /** How many bytes will arrive, when that is known. */
  readonly total: number | undefined;
  readonly chunks: AsyncGenerator<Bytes, void, undefined>;
}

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
      throw new Error(`The file has more than ${maxBytes.toLocaleString("en")} bytes`);
    }
    yield chunk;
  }
}

/** Opens a file. Fails with a message for people. */
export async function openSource(
  data: AixmFile["data"],
  web: Web,
  { maxBytes, onBytes, signal }: SourceOptions,
): Promise<OpenSource> {
  let [stream, total]: [ReadableStream<Bytes> | null, number | undefined] = [null, undefined];
  if (typeof data === "string") {
    const { body, headers } = await web.get(data, signal);
    // The length is that of what is sent, which is not what arrives here when the server packs it.
    const length = headers.get("Content-Encoding") ? null : headers.get("Content-Length");
    [stream, total] = [body, length === null ? undefined : Number(length)];
  } else {
    [stream, total] = [data.stream(), data.size];
  }
  const all = stream === null ? undefined : chunksOf(stream, signal);
  const first = all === undefined ? undefined : await startOf(all, 2);
  if (all === undefined || first === undefined || first.length === 0) {
    throw new Error("The file is empty");
  }
  const chunks = counted(first, all, onBytes);
  return { total, chunks: limited(isGzip(first) ? unpacked(chunks, signal) : chunks, maxBytes) };
}
