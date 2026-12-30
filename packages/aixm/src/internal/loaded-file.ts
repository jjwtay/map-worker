/** One file: reads it, and knows how far it is. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { isZip, openSource, type Web } from "@map-worker/toolkit/loading";

import type { AixmFile, AixmFileStatus, AixmStatus } from "../types.js";
import { type ReadPiece, readPieces } from "./pieces.js";

/** What is in a file, once all of it was read and joined with the others. */
export interface Contents {
  readonly features: number;
  readonly problems: number;
  readonly bbox: BoundingBox | undefined;
}

export interface LoadOptions {
  readonly web: Web;
  readonly maxBytes: number;
  /** Gets each piece, and is waited for. */
  readonly onPiece: (piece: ReadPiece) => Promise<void>;
  /** Is called at the end, and after a failure, and says what there is. */
  readonly onEnd: () => Promise<Contents>;
}

export class LoadedFile {
  readonly id: string;
  isShown = true;
  readonly #data: AixmFile["data"];
  readonly #stop = new AbortController();
  #status: AixmStatus = { type: "loading", bytes: 0 };

  constructor({ id, data }: AixmFile) {
    this.id = id;
    this.#data = data;
  }

  get isStopped(): boolean {
    return this.#stop.signal.aborted;
  }

  get status(): AixmFileStatus {
    return { file: this.id, shown: this.isShown, status: this.#status };
  }

  stop(): void {
    this.#stop.abort();
  }

  /** Reads it to its end. It does not fail, since the status says that. */
  async load({ web, maxBytes, onPiece, onEnd }: LoadOptions): Promise<void> {
    const { signal } = this.#stop;
    const start = performance.now();
    let [bytes, problems] = [0, 0];
    try {
      signal.throwIfAborted();
      const onBytes = (count: number): void => {
        bytes += count;
      };
      const source = await openSource(this.#data, web, { maxBytes, onBytes, signal });
      const { total, chunks } = source;
      if (isZip(source.start)) {
        // This lets go of the file, which nobody reads.
        await chunks.return();
        throw new Error("This is a zip file. Unpack it first, and load the files that are in it");
      }
      const onProblem = (): void => {
        problems += 1;
      };
      for await (const piece of readPieces(chunks, { file: this, onProblem })) {
        signal.throwIfAborted();
        this.#status = { type: "loading", bytes, ...(total !== undefined && { total }) };
        await onPiece(piece);
        signal.throwIfAborted();
      }
      const { bbox, ...contents } = await onEnd();
      this.#status = {
        type: "loaded",
        milliseconds: performance.now() - start,
        features: contents.features,
        problems: problems + contents.problems,
        ...(bbox !== undefined && { bbox }),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const contents = signal.aborted ? undefined : await onEnd().catch(() => {});
      this.#status = { type: "failed", message, features: contents?.features ?? 0 };
    }
  }
}
