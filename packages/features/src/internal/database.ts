/** Keeps the rows of layers in IndexedDB. */
import type { FeatureField } from "@map-worker/core/plugin";

import { databaseName } from "./lock.js";
import type { Row } from "./memory-layer.js";

/** What is kept of a layer besides its rows. */
export interface SavedLayer {
  readonly name: string;
  readonly fields: readonly FeatureField[];
  /** The number for the next feature without an id. */
  readonly nextId: number;
}

/** A row to write, or the id of one to delete. */
export interface RowChange {
  readonly layer: string;
  readonly id: string;
  readonly row: Row | undefined;
}

const LAYERS = "layers";
const ROWS = "rows";
const VERSION = 1;

async function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error));
  });
}

export class Database {
  readonly #database: IDBDatabase;

  private constructor(database: IDBDatabase) {
    this.#database = database;
  }

  static async open(name: string): Promise<Database> {
    const request = indexedDB.open(databaseName(name), VERSION);
    request.addEventListener("upgradeneeded", () => {
      request.result.createObjectStore(LAYERS, { keyPath: "name" });
      request.result.createObjectStore(ROWS, { keyPath: ["layer", "id"] });
    });
    return new Database(await resultOf(request));
  }

  static async delete(name: string): Promise<void> {
    await resultOf(indexedDB.deleteDatabase(databaseName(name)));
  }

  /** What was saved of a layer, or `undefined` when it never was. */
  async read(
    layer: string,
  ): Promise<{ readonly saved: SavedLayer; readonly rows: readonly Row[] } | undefined> {
    const transaction = this.#database.transaction([LAYERS, ROWS]);
    // Only `write` has put something there. A list comes after all text in the order of keys.
    const [saved, rows] = await Promise.all([
      resultOf<SavedLayer | undefined>(transaction.objectStore(LAYERS).get(layer)),
      resultOf<Row[]>(
        transaction.objectStore(ROWS).getAll(IDBKeyRange.bound([layer], [layer, []])),
      ),
    ]);
    return saved === undefined ? undefined : { saved, rows };
  }

  /** Writes all of it, or nothing and rejects. */
  async write(layers: readonly SavedLayer[], changes: readonly RowChange[]): Promise<void> {
    const transaction = this.#database.transaction([LAYERS, ROWS], "readwrite");
    const done = new Promise<void>((resolve, reject) => {
      transaction.addEventListener("complete", () => resolve());
      transaction.addEventListener("abort", () =>
        reject(transaction.error ?? new Error("the features could not be saved")),
      );
    });
    try {
      const [layerStore, rowStore] = [
        transaction.objectStore(LAYERS),
        transaction.objectStore(ROWS),
      ];
      for (const layer of layers) {
        layerStore.put(layer);
      }
      for (const { layer, id, row } of changes) {
        if (row === undefined) {
          rowStore.delete([layer, id]);
        } else {
          rowStore.put({ ...row, layer });
        }
      }
    } catch (error) {
      done.catch(() => {});
      transaction.abort();
      throw error;
    }
    return done;
  }

  close(): void {
    this.#database.close();
  }
}
