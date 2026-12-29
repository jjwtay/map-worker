/** One file of a layer: reads it, and knows how far it is. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";
import { openSource, type Web } from "@map-worker/toolkit/loading";

import type { GpxFile, GpxStatus } from "../types.js";
import { type GpxFeature, readFeatures } from "./read-features.js";
import type { Turns } from "./turns.js";

/** What the files of all layers have in common. */
export interface Shared {
  readonly web: Web;
  readonly turns: Turns;
  readonly minElevationChange: number;
  readonly maxBytes: number;
}

export class LoadedFile {
  readonly id: string;
  /** Its place among the files of the layer. */
  readonly order: number;
  /** The ids of its features so far. */
  readonly features: string[] = [];
  readonly #data: GpxFile["data"];
  readonly #stop = new AbortController();
  #status: GpxStatus = { type: "loading", bytes: 0 };
  #box: BoundingBox | undefined;

  constructor({ id, data }: GpxFile, order: number) {
    this.id = id;
    this.#data = data;
    this.order = order;
  }

  get status(): GpxStatus {
    return this.#status;
  }

  /** The box around what was read so far. */
  get box(): BoundingBox | undefined {
    return this.#box;
  }

  get isStopped(): boolean {
    return this.#stop.signal.aborted;
  }

  stop(): void {
    this.#stop.abort();
  }

  /**
   * Reads it to its end. It does not fail, since the status says that.
   *
   * @param onFeatures - Gets the features, a few after each piece of the file.
   */
  async load(
    { web, turns, minElevationChange, maxBytes }: Shared,
    onFeatures: (features: readonly GpxFeature[]) => Promise<void>,
  ): Promise<void> {
    const { signal } = this.#stop;
    const start = performance.now();
    let [bytes, problems] = [0, 0];
    try {
      signal.throwIfAborted();
      const onBytes = (count: number): void => {
        bytes += count;
      };
      const source = await openSource(this.#data, web, { maxBytes, onBytes, signal });
      const { total } = source;
      const onProblem = (): void => {
        problems += 1;
      };
      const options = { file: this.id, minElevationChange, onProblem };
      for await (const features of readFeatures(source.chunks, options)) {
        signal.throwIfAborted();
        this.#box = features.reduce((box, { shape }) => union(box, shape?.box), this.#box);
        this.#status = { type: "loading", bytes, ...(total !== undefined && { total }) };
        await onFeatures(features);
        this.features.push(...features.map(({ feature }) => feature.id));
        await turns.next();
        signal.throwIfAborted();
      }
      this.#status = {
        type: "loaded",
        milliseconds: performance.now() - start,
        features: this.features.length,
        problems,
        ...(this.#box !== undefined && { bbox: this.#box }),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#status = { type: "failed", message, features: this.features.length };
    }
  }
}
