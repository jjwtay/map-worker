/** Reads the shapes of a large file as images need them, and keeps them. */
import { type BoundingBox, yieldToMessages } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";
import { Pace } from "@map-worker/toolkit/loading";
import type { OpenShapefile } from "@shapefile-ts/parser";

import { sizeOf } from "./boxes.js";
import type { Budget } from "./budget.js";
import { prepare, type Prepared } from "./prepare.js";
import { ShapeCache } from "./shape-cache.js";
import type { ShapeSource } from "./shape-source.js";

/** An image that waits for the shapes in a box. */
interface Waiting {
  readonly box: BoundingBox;
  readonly isAhead: boolean;
  readonly signal: AbortSignal;
  readonly done: () => void;
  readonly failed: (reason: unknown) => void;
}

/** Images that wait for one reading, and the box around all of theirs. */
interface Batch {
  readonly box: BoundingBox;
  readonly images: readonly Waiting[];
}

/** Takes images together that are beside each other. Far from each other, much is between them. */
function batchOf(waiting: readonly Waiting[]): Batch | undefined {
  const [first] = waiting;
  if (first === undefined) {
    return undefined;
  }
  let { box } = first;
  let size = sizeOf(box);
  const images = [first];
  for (const image of waiting.slice(1)) {
    const both = union(box, image.box);
    if (sizeOf(both) <= 2 * (size + sizeOf(image.box))) {
      box = both;
      size += sizeOf(image.box);
      images.push(image);
    }
  }
  return { box, images };
}

export class PartShapes implements ShapeSource {
  readonly #file: OpenShapefile;
  readonly #budget: Budget;
  readonly #cache: ShapeCache;
  /** Makes a box in degrees one of the file. Nothing when the file has nothing there. */
  readonly #toFile: (box: BoundingBox) => BoundingBox | undefined;
  /** Whether the shapes are from another system, as for {@link prepare}. */
  readonly #isConverted: boolean;
  #waiting: readonly Waiting[] = [];
  #isReading = false;

  constructor(
    file: OpenShapefile,
    budget: Budget,
    toFile: (box: BoundingBox) => BoundingBox | undefined = (box) => box,
    isConverted = false,
  ) {
    this.#file = file;
    this.#budget = budget;
    this.#cache = new ShapeCache(budget);
    this.#toFile = toFile;
    this.#isConverted = isConverted;
  }

  async near(
    box: BoundingBox,
    signal: AbortSignal,
    isAhead: boolean,
  ): Promise<readonly Prepared[]> {
    if (!this.#cache.isComplete(box)) {
      await this.#read(box, signal, isAhead);
    }
    return this.#cache.near(box);
  }

  inMemory(box: BoundingBox): readonly Prepared[] | undefined {
    return this.#cache.isComplete(box) ? this.#cache.near(box) : undefined;
  }

  dispose(): void {
    this.#budget.delete(this.#cache);
  }

  /** Waits until all shapes in a box are in the cache. They stay there until the next message. */
  async #read(box: BoundingBox, signal: AbortSignal, isAhead: boolean): Promise<void> {
    signal.throwIfAborted();
    let onAbort: (() => void) | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const image: Waiting = { box, signal, isAhead, done: resolve, failed: reject };
        this.#waiting = [...this.#waiting, image];
        onAbort = () => {
          this.#waiting = this.#waiting.filter((one) => one !== image);
          reject(signal.reason);
        };
        signal.addEventListener("abort", onAbort, { once: true });
        if (!this.#isReading) {
          void this.#readAll();
        }
      });
    } finally {
      if (onAbort !== undefined) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  }

  /** Reads for all images that wait, one batch after the other. So nothing is read twice. */
  async #readAll(): Promise<void> {
    this.#isReading = true;
    // The other images of the same map are in the messages that are waiting.
    await yieldToMessages();
    for (;;) {
      for (const { box, done } of this.#waiting) {
        if (this.#cache.isComplete(box)) {
          done();
        }
      }
      this.#waiting = this.#waiting.filter(({ box }) => !this.#cache.isComplete(box));
      const urgent = this.#waiting.filter(({ isAhead }) => !isAhead);
      const batch = batchOf(urgent.length > 0 ? urgent : this.#waiting);
      if (batch !== undefined) {
        this.#waiting = this.#waiting.filter((image) => !batch.images.includes(image));
        await this.#readBatch(batch);
      }
      // Those that waited take their shapes now, before some of them can go.
      await yieldToMessages();
      this.#budget.trim();
      if (this.#waiting.length === 0) {
        break;
      }
    }
    this.#isReading = false;
  }

  async #readBatch({ box, images }: Batch): Promise<void> {
    const own = new AbortController();
    const onAbort = (): void => {
      if (images.every(({ signal }) => signal.aborted)) {
        own.abort(images[0]?.signal.reason);
      }
    };
    for (const { signal } of images) {
      signal.addEventListener("abort", onAbort, { once: true });
    }
    const cache = this.#cache;
    cache.isBusy = true;
    try {
      const pace = new Pace(own.signal);
      const inFile = this.#toFile(box);
      const records =
        inFile === undefined
          ? []
          : this.#file.records({
              attributes: false,
              box: inFile,
              without: (number) => cache.has(number),
              signal: own.signal,
            });
      for await (const { number, shape } of records) {
        cache.add(number, shape === null ? [] : prepare(number, shape, this.#isConverted));
        if (pace.isTired()) {
          await pace.rest();
        }
      }
      cache.complete(box);
      for (const { done } of images) {
        done();
      }
    } catch (error) {
      for (const { failed } of images) {
        failed(error);
      }
    } finally {
      cache.isBusy = false;
      for (const { signal } of images) {
        signal.removeEventListener("abort", onAbort);
      }
    }
  }
}
