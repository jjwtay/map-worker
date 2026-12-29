import type {
  BoundingBox,
  FeatureDescription,
  FeatureEdit,
  FeatureFilter,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
} from "@map-worker/core/plugin";

import type { FeatureStore, SavedStoreLayer, Shape, StoreEditAnswer } from "../store-types.js";
import { Database, type RowChange, type SavedLayer } from "./database.js";
import { lock } from "./lock.js";
import { MemoryLayer } from "./memory-layer.js";
import { type LayerChange, Tables } from "./tables.js";

const savedOf = ({ name, fields, nextId }: MemoryLayer): SavedLayer => ({ name, fields, nextId });

/** The layer as it was saved. Otherwise as it begins, which is saved then. */
async function restore(database: Database, layer: SavedStoreLayer): Promise<MemoryLayer> {
  const { name } = layer;
  const found = await database.read(name);
  if (found !== undefined) {
    const { saved, rows } = found;
    const { fields = saved.fields } = layer;
    return MemoryLayer.restored({ name, fields, nextId: saved.nextId }, rows);
  }
  const { fields, features } = await layer.load();
  const loaded = MemoryLayer.of({ name, fields: layer.fields ?? fields, features });
  const changes = loaded.rows().map((row): RowChange => ({ layer: name, id: row.id, row }));
  await database.write([savedOf(loaded)], changes);
  return loaded;
}

/**
 * Keeps features in memory like {@link MemoryStore}, and saves every edit in IndexedDB. An edit is only
 * seen once it is saved.
 *
 * @example
 * ```ts
 * const store = await SavedStore.open("my-towns", [
 *   { name: "towns", load: async () => ({ fields, features }) },
 * ]);
 * ```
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

  /**
   * Takes what is saved under a name, until it is closed.
   *
   * @param name - The name, which is only for this browser and this website.
   * @param layers - The layers. Others that were saved under this name stay there.
   * @throws Error when another worker or tab has it, or when a layer could not be loaded.
   */
  static async open(name: string, layers: readonly SavedStoreLayer[]): Promise<SavedStore> {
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

  /** The fields of a layer, and the conditions that it can look for. */
  describe(layer: string): FeatureDescription | undefined {
    return this.#tables.describe(layer);
  }

  /** Gives features of a layer. */
  async query(query: FeatureQuery, signal: AbortSignal): Promise<FeaturePage> {
    return this.#tables.query(query, signal);
  }

  /** Counts features of a layer. */
  async count(selection: FeatureSelection, signal: AbortSignal): Promise<number> {
    return this.#tables.count(selection, signal);
  }

  /** Gives what is to be drawn in each box, as {@link MemoryStore.shapes} does. */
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
