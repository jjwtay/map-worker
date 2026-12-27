import {
  type BoundingBox,
  type FeatureDescription,
  type FeatureEdit,
  type FeaturePage,
  type FeatureQuery,
  type FeatureSelection,
  MapWorkerError,
} from "@map-worker/core/plugin";

import type {
  ChangedArea,
  FeatureStore,
  Shape,
  StoreEditAnswer,
  StoreLayer,
} from "../store-types.js";
import { FILTERS } from "./filter.js";
import { boxOf, type Change, MemoryLayer } from "./memory-layer.js";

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
  readonly #layers: ReadonlyMap<string, MemoryLayer>;

  /**
   * @param layers - The layers, and the features that they begin with.
   * @throws MapWorkerError with the code `InvalidFeature` when a feature does not fit its layer.
   */
  constructor(layers: readonly StoreLayer[]) {
    this.#layers = new Map(layers.map((layer) => [layer.name, new MemoryLayer(layer)]));
  }

  /** The fields of a layer, and the conditions that it can look for: all but the spatial ones. */
  describe(layer: string): FeatureDescription | undefined {
    const found = this.#layers.get(layer);
    return found === undefined ? undefined : { fields: found.fields, filters: FILTERS };
  }

  /** Gives features of a layer. */
  async query(query: FeatureQuery, _signal: AbortSignal): Promise<FeaturePage> {
    const { limit, offset = 0, sortBy } = query;
    const layer = this.#get(query.layer);
    const found = layer.sort(layer.select(query), sortBy);
    return {
      features: found.slice(offset, offset + limit).map((row) => layer.read(row, query)),
      more: found.length > offset + limit,
    };
  }

  /** Counts features of a layer. */
  async count(selection: FeatureSelection, _signal: AbortSignal): Promise<number> {
    return this.#get(selection.layer).select(selection).length;
  }

  /** Gives what is to be drawn in each box, in the order in which the features were added. */
  async shapes(
    layer: string,
    boxes: readonly BoundingBox[],
    _signal: AbortSignal,
  ): Promise<readonly (readonly Shape[])[]> {
    const found = this.#get(layer);
    return boxes.map((box) => found.shapes(box));
  }

  /** Makes all of the changes, or none and rejects. */
  async edit(edits: readonly FeatureEdit[]): Promise<StoreEditAnswer> {
    const done: { readonly layer: MemoryLayer; readonly change: Change }[] = [];
    const ids: string[] = [];
    const changed: ChangedArea[] = [];
    try {
      for (const edit of edits) {
        const layer = this.#get(edit.layer);
        const change = layer.changeOf(edit);
        layer.apply(change);
        done.push({ layer, change });
        const { before, after } = change;
        ids.push((after ?? before)?.id ?? "");
        for (const bbox of [boxOf(before), boxOf(after)]) {
          if (bbox !== undefined) {
            changed.push({ layer: edit.layer, bbox });
          }
        }
      }
    } catch (error) {
      for (const { layer, change } of done.toReversed()) {
        layer.apply({ before: change.after, after: change.before });
      }
      throw error;
    }
    return { ids, changed };
  }

  #get(layer: string): MemoryLayer {
    const found = this.#layers.get(layer);
    if (found === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${layer}"`, layer);
    }
    return found;
  }
}
