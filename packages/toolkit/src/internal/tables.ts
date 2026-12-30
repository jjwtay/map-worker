/** The layers of a store in memory, and what is asked of them. */
import {
  type BoundingBox,
  type FeatureDescription,
  type FeatureEdit,
  type FeatureField,
  type FeatureFilter,
  type FeaturePage,
  type FeatureQuery,
  type FeatureSelection,
  MapWorkerError,
} from "@map-worker/core/plugin";

import type { ChangedArea, Shape, StoreEditAnswer } from "../store-types.js";
import { FILTERS } from "./filter.js";
import type { MemoryLayer } from "./memory-layer.js";
import { boxOf, type Change } from "./row.js";
import { sorted } from "./row-order.js";

/** A change of a row, and the layer that it is in. */
export interface LayerChange {
  readonly layer: MemoryLayer;
  readonly change: Change;
}

/** Edits that can be made, and what to answer then. */
export interface Prepared {
  readonly changes: readonly LayerChange[];
  readonly answer: StoreEditAnswer;
}

export class Tables {
  readonly #layers: ReadonlyMap<string, MemoryLayer>;

  constructor(layers: readonly MemoryLayer[]) {
    this.#layers = new Map(layers.map((layer) => [layer.name, layer]));
  }

  describe(layer: string): FeatureDescription | undefined {
    const found = this.#layers.get(layer);
    return found === undefined ? undefined : { fields: found.fields, filters: FILTERS };
  }

  addFields(layer: string, fields: readonly FeatureField[]): void {
    this.#get(layer).addFields(fields);
  }

  async query(query: FeatureQuery, signal: AbortSignal): Promise<FeaturePage> {
    const { limit, offset = 0, sortBy } = query;
    const layer = this.#get(query.layer);
    const found = sorted(await layer.select(query, signal), sortBy, layer.fields);
    return {
      features: found.slice(offset, offset + limit).map((row) => layer.read(row, query)),
      more: found.length > offset + limit,
    };
  }

  async count(selection: FeatureSelection, signal: AbortSignal): Promise<number> {
    return (await this.#get(selection.layer).select(selection, signal)).length;
  }

  async shapes(
    layer: string,
    boxes: readonly BoundingBox[],
    signal: AbortSignal,
    filters?: readonly (FeatureFilter | undefined)[],
  ): Promise<readonly (readonly Shape[])[]> {
    return this.#get(layer).shapes(boxes, filters, signal);
  }

  /** Finds out what the edits change, without making the changes. Throws when one is refused. */
  prepare(edits: readonly FeatureEdit[]): Prepared {
    const changes: LayerChange[] = [];
    const ids: string[] = [];
    const changed: ChangedArea[] = [];
    try {
      for (const edit of edits) {
        const layer = this.#get(edit.layer);
        const change = layer.changeOf(edit);
        // The next edit can be about the same feature. All of it is undone at the end.
        layer.apply(change);
        changes.push({ layer, change });
        const { before, after } = change;
        ids.push((after ?? before)?.id ?? "");
        for (const bbox of [boxOf(before), boxOf(after)]) {
          if (bbox !== undefined) {
            changed.push({ layer: edit.layer, bbox });
          }
        }
      }
    } finally {
      for (const { layer, change } of changes.toReversed()) {
        layer.apply({ before: change.after, after: change.before });
      }
    }
    return { changes, answer: { ids, changed } };
  }

  /** Makes changes that were prepared, when there were no others since then. */
  apply(changes: readonly LayerChange[]): void {
    for (const { layer, change } of changes) {
      layer.apply(change);
    }
  }

  #get(layer: string): MemoryLayer {
    const found = this.#layers.get(layer);
    if (found === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${layer}"`, layer);
    }
    return found;
  }
}
