/** Reads files on a server: whole, or in parts when they are large and the server has parts. */
import type { Web } from "@map-worker/toolkit/loading";
import type { ReadRange } from "@shapefile-ts/parser";

/** The file is another one than before, so what was read of it does not fit any more. */
export class FileChanged extends Error {
  constructor(url: string) {
    super(`"${url}" has changed while it was read`);
  }
}

export interface LoadOptions {
  /** Whether it is an error when the file is not there. */
  readonly isNeeded: boolean;
  /** Is called with how many bytes have come, each time. It can throw to stop. */
  readonly onBytes: (count: number) => void;
  /** Is called once there is an answer: whether all of the file is coming, and how much that is. */
  readonly onAnswer?: (isWhole: boolean, bytes: number | undefined) => void;
  readonly signal: AbortSignal;
  /** Whether it was read before, so that the browser can have a version that is too old. */
  readonly isAgain?: boolean;
}

export interface RemoteOptions extends LoadOptions {
  /** How many bytes to ask for at first. A file that has fewer comes with this one request. */
  readonly firstBytes: number;
}

/** Some servers have a page for whatever is not there, with a status as if it were. */
const isPage = ({ headers }: Response): boolean =>
  /^text\/html\b/i.test(headers.get("Content-Type") ?? "");

/** The bytes of an answer. Safari cannot go through a stream with `for await`. */
async function bodyOf(
  { body }: Response,
  onBytes: (count: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const reader = body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  try {
    for (;;) {
      const next = await reader?.read();
      if (next === undefined || next.done) {
        break;
      }
      onBytes(next.value.length);
      chunks.push(next.value);
    }
  } finally {
    await reader?.cancel().catch(() => {});
  }
  return new Uint8Array(await new Blob(chunks).arrayBuffer());
}

/** The answer when the file is there. Without one, it is an error, unless nobody needs the file. */
async function found(
  url: string,
  answer: Response,
  isNeeded: boolean,
): Promise<Response | undefined> {
  if (answer.ok && !isPage(answer)) {
    return answer;
  }
  await answer.body?.cancel();
  // S3 answers with 403 when it does not want to say that a file is not there.
  if (!isNeeded && (answer.ok || [403, 404, 410].includes(answer.status))) {
    return undefined;
  }
  throw new Error(
    answer.ok
      ? `The server answered with a web page, and not with "${url}"`
      : `The server answered to "${url}" with status ${answer.status}`,
  );
}

/** The length of what is sent, unless it is compressed on the way. */
function lengthOf({ headers }: Response): number | undefined {
  const length = headers.get("Content-Encoding") ? null : headers.get("Content-Length");
  return length === null ? undefined : Number(length);
}

/** The length of the whole file. A server has to allow it that other sites see that. */
function totalOf({ headers }: Response): string {
  return /\/(\d+)$/.exec(headers.get("Content-Range") ?? "")?.[1] ?? "";
}

/**
 * What is different when the file is another one. Other sites only see when it was modified. Servers
 * that share their work can have different tags for the same file, so that is only the second choice.
 */
function versionOf(answer: Response): string {
  const { headers } = answer;
  return `${headers.get("Last-Modified") ?? headers.get("ETag") ?? ""} ${totalOf(answer)}`;
}

/** Loads all of a file, or gives nothing when it is not there. */
export async function loadWhole(
  url: string,
  web: Web,
  { isNeeded, onBytes, onAnswer, signal, isAgain = false }: LoadOptions,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const answer = await found(url, await web.ask(url, signal, { isAgain }), isNeeded);
  onAnswer?.(true, answer === undefined ? 0 : lengthOf(answer));
  return answer === undefined ? undefined : bodyOf(answer, onBytes);
}

/**
 * Begins to read a file.
 *
 * @returns All of it when it is small, or when the server has no parts. Otherwise a function that
 * reads a part, or nothing when the file is not there.
 */
export async function openRemote(
  url: string,
  web: Web,
  { firstBytes, isNeeded, onBytes, onAnswer, signal, isAgain = false }: RemoteOptions,
): Promise<Uint8Array<ArrayBuffer> | ReadRange | undefined> {
  const answer = await web.ask(url, signal, { isAgain, range: [0, firstBytes] });
  if (answer.status === 416) {
    // Not even the first byte is there.
    await answer.body?.cancel();
    return new Uint8Array(0);
  }
  const first = await found(url, answer, isNeeded);
  const isPart = first?.status === 206;
  onAnswer?.(!isPart, first === undefined ? 0 : isPart ? undefined : lengthOf(first));
  if (first === undefined) {
    return undefined;
  }
  const start = await bodyOf(first, onBytes);
  if (first.status !== 206 || start.length < firstBytes || totalOf(first) === `${firstBytes}`) {
    return start;
  }
  const version = versionOf(first);
  return async (offset, length, given) => {
    const both = given === null ? signal : AbortSignal.any([signal, given]);
    both.throwIfAborted();
    if (offset + length <= start.length) {
      return start.subarray(offset, offset + length);
    }
    const part = await web.ask(url, both, { isPart: true, range: [offset, length] });
    if (part.status === 416) {
      await part.body?.cancel();
      return new Uint8Array(0);
    }
    if (part.ok && (part.status !== 206 || versionOf(part) !== version)) {
      await part.body?.cancel();
      throw new FileChanged(url);
    }
    await found(url, part, true);
    return bodyOf(part, onBytes);
  };
}
