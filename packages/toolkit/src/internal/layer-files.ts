import { MapWorkerError } from "@map-worker/core/plugin";

/**
 * Finds out whether the worker can load something. It does not know the page, so it cannot complete an
 * address such as `/rides.gpx`.
 *
 * @param data - A file, or the address of one.
 * @throws TypeError when it is an address that is not complete.
 */
export function checkAddress(data: unknown): void {
  if (typeof data === "string" && !URL.canParse(data)) {
    throw new TypeError(`"${data}" is not a complete address, which the worker needs`);
  }
}

/**
 * The files of a layer, or of a plugin, which are found by their ids. Its errors are the same for all
 * plugins that have files.
 *
 * @example
 * ```ts
 * const files = new LayerFiles((source: GpxFile) => new LoadedFile(source), layer.name);
 * for (const file of files.add(message.files)) {
 *   file.load();
 * }
 * ```
 */
export class LayerFiles<
  S extends { readonly id: string; readonly data: unknown },
  F extends { readonly id: string },
> implements Iterable<F> {
  readonly #files = new Map<string, F>();
  readonly #make: (source: S) => F;
  readonly #layer: string | undefined;

  /**
   * @param make - Makes what is kept of a file. It is only called when all of a list can be added.
   * @param layer - The name of the layer that they are in, for errors.
   */
  constructor(make: (source: S) => F, layer?: string) {
    this.#make = make;
    this.#layer = layer;
  }

  /**
   * Adds all of the files, or none and throws.
   *
   * @returns What was made of them, in their order.
   * @throws MapWorkerError when there is one with such an id, and TypeError as {@link checkAddress}.
   */
  add(sources: readonly S[]): readonly F[] {
    const ids = new Set(this.#files.keys());
    for (const { id, data } of sources) {
      if (ids.has(id)) {
        throw this.#error(`There is a file "${id}" already`);
      }
      checkAddress(data);
      ids.add(id);
    }
    return sources.map((source) => {
      const file = this.#make(source);
      this.#files.set(source.id, file);
      return file;
    });
  }

  /** Whether this very file is one of them, and was not taken away. */
  includes(file: F): boolean {
    return this.#files.get(file.id) === file;
  }

  /** @throws MapWorkerError when there is no file with this id. */
  get(id: string): F {
    const file = this.#files.get(id);
    if (file === undefined) {
      throw this.#error(`There is no file "${id}"`);
    }
    return file;
  }

  /**
   * Takes a file away, and gives it back.
   *
   * @throws MapWorkerError when there is no file with this id.
   */
  remove(id: string): F {
    const file = this.get(id);
    this.#files.delete(id);
    return file;
  }

  /** All of them, in the order in which they were added. */
  [Symbol.iterator](): Iterator<F> {
    return this.#files.values();
  }

  #error(message: string): MapWorkerError {
    return new MapWorkerError("PluginFailed", message, this.#layer);
  }
}
