/** Reads a file in chunks, from the user or from the web, and finds out what it is. */
import type { KmlFile } from "../types.js";
import type { Web } from "./web.js";

export interface OpenSource {
  /** How many bytes the file has, when that is known. */
  readonly total: number | undefined;
  /** Whether it is a zip archive. Names can be wrong, so its first bytes say it. */
  readonly isKmz: boolean;
  readonly chunks: AsyncGenerator<Uint8Array, void, undefined>;
}

/** Whether these are the first bytes of a zip archive. */
function isZip(start: Uint8Array): boolean {
  return [0x50, 0x4b, 3, 4].every((byte, index) => start[index] === byte);
}

async function openStream(
  { data, bytes }: KmlFile,
  web: Web,
  signal: AbortSignal,
): Promise<{
  readonly stream: ReadableStream<Uint8Array<ArrayBuffer>>;
  readonly total: number | undefined;
}> {
  if (typeof data !== "string") {
    return { stream: data.stream(), total: data.size };
  }
  const { body, headers } = await web.get(data, signal);
  if (body === null) {
    throw new Error("The file is empty");
  }
  // The length is that of what is sent, which is less than what arrives here when it is compressed.
  const length = headers.get("Content-Encoding") ? null : headers.get("Content-Length");
  return { stream: body, total: length === null ? bytes : Number(length) };
}

/** Safari cannot go through a stream with `for await`. */
async function* read(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  first: Uint8Array,
  onBytes: (count: number) => void,
  signal: AbortSignal,
): AsyncGenerator<Uint8Array, void, undefined> {
  try {
    onBytes(first.length);
    yield first;
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        return;
      }
      onBytes(value.length);
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export async function openSource(
  source: KmlFile,
  web: Web,
  onBytes: (count: number) => void,
  signal: AbortSignal,
): Promise<OpenSource> {
  const { stream, total } = await openStream(source, web, signal);
  const reader = stream.getReader();
  let first = new Uint8Array(0);
  // A chunk can be shorter than the four bytes that are looked at.
  while (first.length < 4) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    const joined = new Uint8Array(first.length + value.length);
    joined.set(first);
    joined.set(value, first.length);
    first = joined;
  }
  if (first.length === 0) {
    throw new Error("The file is empty");
  }
  return { total, isKmz: isZip(first), chunks: read(reader, first, onBytes, signal) };
}

/** All of a file in one piece, as a zip archive is read. */
export async function bytesOf(chunks: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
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
