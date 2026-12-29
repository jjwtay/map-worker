import type {
  BoundingBox,
  FeatureDescription,
  FeatureEdit,
  FeatureFilter,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
} from "@map-worker/core/plugin";

import type { FeatureStore, Shape, StoreEditAnswer } from "../store-types.js";
import type { FeatureLayer } from "../types.js";
import { Database, type RowChange, type SavedLayer } from "./database.js";
import { lock } from "./lock.js";
import { MemoryLayer } from "./memory-layer.js";
import { readLayer } from "./read-data.js";
import { type LayerChange, Tables } from "./tables.js";

const savedOf = ({ name, fields, nextId }: MemoryLayer): SavedLayer => ({ name, fields, nextId });

/** The layer as it was saved. Otherwise as its data has it, which is saved then. */
async function restore(database: Database, layer: FeatureLayer): Promise<MemoryLayer> {
  const { name } = layer;
  const found = await database.read(name);
  if (found !== undefined) {
    const { saved, rows } = found;
    const { fields = saved.fields } = layer;
    return MemoryLayer.restored({ name, fields, nextId: saved.nextId }, rows);
  }
  const loaded = MemoryLayer.of(await readLayer(layer));
  const changes = loaded.rows().map((row): RowChange => ({ layer: name, id: row.id, row }));
  await database.write([savedOf(loaded)], changes);
  return loaded;
}

/**
 * Keeps features in memory like `MemoryStore`, and saves every edit in IndexedDB. An edit is only
 * seen once it is saved.
 */
export class SavedStore implements FeatureStore {
  readonly #tables: Tables;
  readonly #database: Database;
  readonly #release: () => void;
  /** Settles when the last edit is done. It never rejects. */
  #last: Promise<unknown> = Promise.resolve();

  private constructor(tables: Tables, database: Database, release: () => void) {
    this.#tables = tables;
    this.#database = database;
    this.#release = release;
  }

  /** Takes what is saved under a name. It is an error when another worker has it. */
  static async open(name: string, layers: readonly FeatureLayer[]): Promise<SavedStore> {
    const release = await lock(name);
    let database: Database | undefined;
    try {
      const opened = await Database.open(name);
      database = opened;
      const restored = await Promise.all(layers.map(async (layer) => restore(opened, layer)));
      return new SavedStore(new Tables(restored), opened, release);
    } catch (error) {
      database?.close();
      release();
      throw error;
    }
  }

  describe(layer: string): FeatureDescription | undefined {
    return this.#tables.describe(layer);
  }

  async query(query: FeatureQuery, signal: AbortSignal): Promise<FeaturePage> {
    return this.#tables.query(query, signal);
  }

  async count(selection: FeatureSelection, signal: AbortSignal): Promise<number> {
    return this.#tables.count(selection, signal);
  }

  async shapes(
    layer: string,
    boxes: readonly BoundingBox[],
    signal: AbortSignal,
    filters?: readonly (FeatureFilter | undefined)[],
  ): Promise<readonly (readonly Shape[])[]> {
    return this.#tables.shapes(layer, boxes, signal, filters);
  }

  /** Makes the edits after those that came before, whose changes they build on. */
  async edit(edits: readonly FeatureEdit[]): Promise<StoreEditAnswer> {
    const editing = this.#last.then(async () => this.#edit(edits));
    this.#last = editing.catch(() => {});
    return editing;
  }

  /** Ends the store after the last edit, so that others can have what is saved. */
  async close(): Promise<void> {
    await this.#last;
    this.#database.close();
    this.#release();
  }

  async #edit(edits: readonly FeatureEdit[]): Promise<StoreEditAnswer> {
    const { changes, answer } = this.#tables.prepare(edits);
    const layers = new Set(changes.map(({ layer }) => layer));
    await this.#database.write([...layers].map(savedOf), changes.map(rowChangeOf));
    this.#tables.apply(changes);
    return answer;
  }
}

function rowChangeOf({ layer, change: { before, after } }: LayerChange): RowChange {
  return { layer: layer.name, id: (after ?? before)?.id ?? "", row: after };
}
