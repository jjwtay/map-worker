import { MapWorkerError } from "@map-worker/core/plugin";

/**
 * The layers of a plugin, which it finds by their names. Its errors are those that applications and
 * protocols expect.
 *
 * @example
 * ```ts
 * const layers = new NamedLayers(options.layers.map((source) => new Layer(source)));
 * layers.get(request.layer).render(request, signal);
 * ```
 */
export class NamedLayers<L extends { readonly name: string }> implements Iterable<L> {
  readonly #layers = new Map<string, L>();

  /** @throws MapWorkerError with the code `DuplicateLayer` when two have the same name. */
  constructor(layers: Iterable<L> = []) {
    for (const layer of layers) {
      this.add(layer);
    }
  }

  /** @throws MapWorkerError with the code `DuplicateLayer` when there is one with its name. */
  add(layer: L): void {
    const { name } = layer;
    if (this.#layers.has(name)) {
      throw new MapWorkerError("DuplicateLayer", `There is a layer "${name}" already`, name);
    }
    this.#layers.set(name, layer);
  }

  /**
   * Adds all of the layers, or none and throws.
   *
   * @param changed - Is called once they are there, such as with `layersChanged` of the host, which
   * throws when another plugin has a layer with one of the names. Then all are taken away again.
   * @throws MapWorkerError with the code `DuplicateLayer` when there is one with such a name.
   */
  addAll(layers: Iterable<L>, changed: () => void = () => {}): void {
    const added: string[] = [];
    try {
      for (const layer of layers) {
        this.add(layer);
        added.push(layer.name);
      }
      changed();
    } catch (error) {
      for (const name of added) {
        this.#layers.delete(name);
      }
      throw error;
    }
  }

  /** Whether there is a layer with this name. */
  has(name: string): boolean {
    return this.#layers.has(name);
  }

  /** Whether this very layer is one of them, and was not taken away. */
  includes(layer: L): boolean {
    return this.#layers.get(layer.name) === layer;
  }

  /** @throws MapWorkerError with the code `LayerNotDefined` when there is no layer with this name. */
  get(name: string): L {
    const layer = this.#layers.get(name);
    if (layer === undefined) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }

  /**
   * Takes a layer away, and gives it back.
   *
   * @throws MapWorkerError with the code `LayerNotDefined` when there is no layer with this name.
   */
  remove(name: string): L {
    const layer = this.get(name);
    this.#layers.delete(name);
    return layer;
  }

  /** All of them, in the order in which they were added. */
  [Symbol.iterator](): Iterator<L> {
    return this.#layers.values();
  }
}
