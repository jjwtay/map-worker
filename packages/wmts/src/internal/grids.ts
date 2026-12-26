/** The grids that the layers of WMTS are in, as the page knows them. */
import type { TileGrid } from "@wmts-ts/grid";

/** The grids of one plugin. */
interface Entry {
  readonly plugin: number;
  readonly grids: readonly TileGrid[];
}

const isSame = (one: TileGrid, other: TileGrid): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

export class Grids {
  /** By the handle of a plugin. */
  readonly #entries = new Map<object, Entry>();

  /** Throws when `grids` of a plugin cannot be beside those of the others. */
  check(handle: object, grids: readonly TileGrid[]): void {
    if (grids.length === 0) {
      throw new RangeError("grids has to have at least one item");
    }
    const others = [...this.#entries].filter(([key]) => key !== handle);
    const all = [...others.flatMap(([, entry]) => entry.grids), ...grids];
    const twice = grids.find((grid) =>
      all.some(({ id }, at) => id === grid.id && !isSame(all[at] ?? grid, grid)),
    );
    if (twice !== undefined) {
      throw new RangeError(`There are two grids "${twice.id}" that are not the same`);
    }
  }

  set(handle: object, plugin: number, grids: readonly TileGrid[]): void {
    this.#entries.set(handle, { plugin, grids });
  }

  /** Forgets the grids of all plugins but these. */
  keep(plugins: readonly number[]): void {
    for (const [handle, { plugin }] of this.#entries) {
      if (!plugins.includes(plugin)) {
        this.#entries.delete(handle);
      }
    }
  }

  /** The grid with this `id`, or the only one. */
  find(id: string | undefined): TileGrid {
    const grids = new Map(
      [...this.#entries.values()].flatMap((entry) => entry.grids.map((grid) => [grid.id, grid])),
    );
    const names = [...grids.keys()].map((name) => `"${name}"`).join(", ");
    const [only] = grids.values();
    if (only === undefined) {
      throw new RangeError("There are no layers yet: add those of a plugin with addLayers()");
    }
    if (id === undefined) {
      if (grids.size > 1) {
        throw new RangeError(`There are several grids, so grid has to be one of ${names}`);
      }
      return only;
    }
    const found = grids.get(id);
    if (found === undefined) {
      throw new RangeError(`There is no grid "${id}": grid has to be one of ${names}`);
    }
    return found;
  }
}
