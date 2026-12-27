import type {
  BoundingBox,
  FeatureDescription,
  FeatureEdit,
  FeatureFilter,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
} from "@map-worker/core/plugin";

import type { FeatureStore, Shape, StoreEditAnswer, StoreLayer } from "../store-types.js";
import { MemoryLayer } from "./memory-layer.js";
import { Tables } from "./tables.js";

/**
 * Keeps features in memory, so they are gone when the worker ends. A box finds the features
 * whose own box touches it.
 *
 * @example
 * ```ts
 * const store = new MemoryStore([
 *   { name: "towns", fields: [{ name: "people", type: "integer" }], features },
 * ]);
 * const [shapes] = await store.shapes("towns", [[4, 50, 6, 52]], signal);
 * ```
 */
export class MemoryStore implements FeatureStore {
  readonly #tables: Tables;

  /**
   * @param layers - The layers, and the features that they begin with.
   * @throws MapWorkerError with the code `InvalidFeature` when a feature does not fit its layer.
   */
  constructor(layers: readonly StoreLayer[]) {
    this.#tables = new Tables(layers.map((layer) => MemoryLayer.of(layer)));
  }

  /** The fields of a layer, and the conditions that it can look for: all but the spatial ones. */
  describe(layer: string): FeatureDescription | undefined {
    return this.#tables.describe(layer);
  }

  /** Gives features of a layer. */
  async query(query: FeatureQuery, _signal: AbortSignal): Promise<FeaturePage> {
    return this.#tables.query(query);
  }

  /** Counts features of a layer. */
  async count(selection: FeatureSelection, _signal: AbortSignal): Promise<number> {
    return this.#tables.count(selection);
  }

  /**
   * Gives what is to be drawn in each box, in the order in which the features were added. With
   * `filters`, only what fits one of them, and which one is the first.
   */
  async shapes(
    layer: string,
    boxes: readonly BoundingBox[],
    _signal: AbortSignal,
    filters?: readonly (FeatureFilter | undefined)[],
  ): Promise<readonly (readonly Shape[])[]> {
    return this.#tables.shapes(layer, boxes, filters);
  }

  /** Makes all of the changes, or none and rejects. */
  async edit(edits: readonly FeatureEdit[]): Promise<StoreEditAnswer> {
    const { changes, answer } = this.#tables.prepare(edits);
    this.#tables.apply(changes);
    return answer;
  }
}
