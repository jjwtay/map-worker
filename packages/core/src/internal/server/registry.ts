/** The plugins and their layers. */
import type { LayerPlugin } from "../../plugin-types.js";
import type { InnerLayer, MapLayer, OutdatedArea } from "../../types.js";
import { MapWorkerError } from "../error.js";

/** A layer that can be asked for, with what it inherits. */
export interface NamedLayer {
  /** The number of its plugin. */
  readonly id: number;
  readonly plugin: LayerPlugin;
  readonly crs: ReadonlySet<string>;
  readonly styles: ReadonlySet<string>;
  readonly queryable: boolean;
  /** Its own name, and those of the layers inside of it. */
  readonly within: ReadonlySet<string>;
}

interface Entry {
  readonly plugin: LayerPlugin;
  readonly layers: readonly MapLayer[];
  readonly named: ReadonlyMap<string, NamedLayer>;
}

/** The numbers of the plugins that a protocol has the layers of. */
export type Offered = Pick<ReadonlySet<number>, "has">;

const NOTHING: ReadonlySet<string> = new Set();

/** The names of `layers`, and of those inside of them. */
function namesIn(layers: readonly InnerLayer[]): readonly string[] {
  return layers.flatMap(({ name, layers: inner = [] }) => [name, ...namesIn(inner)]);
}

/** Adds `layers` to `named`, with the CRSs and styles of those around them. */
function collect(
  owner: Pick<NamedLayer, "id" | "plugin">,
  layers: readonly InnerLayer[],
  named: Map<string, NamedLayer>,
  outer: Pick<NamedLayer, "crs" | "styles" | "queryable">,
): void {
  const { plugin } = owner;
  for (const layer of layers) {
    const { name } = layer;
    const crs = new Set([...outer.crs, ...(layer.crs ?? [])]);
    const styles = new Set([...outer.styles, ...(layer.styles ?? []).map((style) => style.name)]);
    const queryable = layer.queryable ?? outer.queryable;
    if (crs.size === 0) {
      throw new MapWorkerError("InvalidLayer", `The layer "${name}" has no CRS`, name);
    }
    if (queryable && (plugin.featureInfo === undefined || !plugin.infoFormats?.length)) {
      const message = `The layer "${name}" is queryable, but its plugin has no featureInfo or no infoFormats`;
      throw new MapWorkerError("InvalidLayer", message, name);
    }
    if (named.has(name)) {
      throw duplicate(name);
    }
    named.set(name, { ...owner, crs, styles, queryable, within: new Set(namesIn([layer])) });
    collect(owner, layer.layers ?? [], named, { crs, styles, queryable });
  }
}

function duplicate(name: string): MapWorkerError {
  return new MapWorkerError("DuplicateLayer", `There is a layer "${name}" already`, name);
}

export class Registry {
  readonly #entries = new Map<number, Entry>();

  /**
   * Reads the layers of a plugin, which is new or has others now. Changes nothing if it throws.
   * Gives the layers and styles that are gone.
   */
  set(id: number, plugin: LayerPlugin): readonly OutdatedArea[] {
    const layers = plugin.layers();
    const named = new Map<string, NamedLayer>();
    collect({ id, plugin }, layers, named, { crs: NOTHING, styles: NOTHING, queryable: false });
    for (const [other, entry] of this.#entries) {
      const taken =
        other === id ? undefined : [...named.keys()].find((name) => entry.named.has(name));
      if (taken !== undefined) {
        throw duplicate(taken);
      }
    }
    const before = this.#entries.get(id)?.named ?? new Map<string, NamedLayer>();
    this.#entries.set(id, { plugin, layers, named });
    return [...before].flatMap(([layer, { styles }]): readonly OutdatedArea[] => {
      const now = named.get(layer);
      return now === undefined
        ? [{ layer }]
        : [...styles].filter((style) => !now.styles.has(style)).map((style) => ({ layer, style }));
    });
  }

  /** Gives the layers that are gone. */
  delete(id: number): readonly OutdatedArea[] {
    const named = this.#entries.get(id)?.named ?? new Map<string, NamedLayer>();
    this.#entries.delete(id);
    return [...named.keys()].map((layer) => ({ layer }));
  }

  /** The name of a layer and those inside of it, or only the name when there is no such layer. */
  within(name: string): ReadonlySet<string> {
    return this.#named(name)?.within ?? new Set([name]);
  }

  #named(name: string): NamedLayer | undefined {
    return [...this.#entries.values()]
      .map(({ named }) => named.get(name))
      .find((found) => found !== undefined);
  }

  /** The number of the plugin that has the layer. */
  owner(name: string): number | undefined {
    return this.#named(name)?.id;
  }

  /** The plugin with this number, which the page knew at some time. */
  get(id: number): LayerPlugin {
    const plugin = this.plugin(id);
    if (plugin === undefined) {
      throw new MapWorkerError("Closed", "The plugin was removed");
    }
    return plugin;
  }

  plugin(id: number): LayerPlugin | undefined {
    return this.#entries.get(id)?.plugin;
  }

  plugins(): readonly LayerPlugin[] {
    return [...this.#entries.values()].map(({ plugin }) => plugin);
  }

  /** The layers of a plugin. */
  layers(id: number): readonly MapLayer[] {
    return this.#entries.get(id)?.layers ?? [];
  }

  /** The layer, when its plugin is one of `offered`. */
  offered(name: string, offered: Offered): NamedLayer {
    const layer = this.#named(name);
    if (layer === undefined || !offered.has(layer.id)) {
      throw new MapWorkerError("LayerNotDefined", `There is no layer "${name}"`, name);
    }
    return layer;
  }

  /** The layer, when its plugin is one of `offered`, and it has this style. */
  styled(name: string, style: string, offered: Offered): NamedLayer {
    const layer = this.offered(name, offered);
    if (style !== "" && !layer.styles.has(style)) {
      const message = `The layer "${name}" has no style "${style}"`;
      throw new MapWorkerError("StyleNotDefined", message, name);
    }
    return layer;
  }

  /** The layer, when its plugin is one of `offered`, and it has this style and CRS. */
  find(name: string, style: string, crs: string, offered: Offered): NamedLayer {
    const layer = this.styled(name, style, offered);
    if (!layer.crs.has(crs)) {
      const message = `The layer "${name}" has ${[...layer.crs].join(", ")}, and not "${crs}"`;
      throw new MapWorkerError("InvalidCRS", message, name);
    }
    return layer;
  }
}
