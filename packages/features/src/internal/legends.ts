/** Finds out what the features of a layer are, for the symbols of its legend. */
import type {
  FeatureFilter,
  FeatureGeometry,
  LegendEntry,
  LegendRequest,
} from "@map-worker/core/plugin";
import { legendEntries, type SymbolKind, type TitledLook } from "@map-worker/toolkit/drawing";
import type { FeatureStore } from "@map-worker/toolkit/store";

/** How many features to look at for one that has a geometry. */
const MOST = 20;

function symbolKindOf({ type }: FeatureGeometry): SymbolKind {
  switch (type) {
    case "Point":
    case "MultiPoint":
      return "point";
    case "LineString":
    case "MultiLineString":
      return "line";
    default:
      return "area";
  }
}

/** The legends of the layers of a store. */
export class Legends {
  readonly #store: Pick<FeatureStore, "query">;
  /** By the layer, what its symbols are, until it is edited. */
  readonly #kinds = new Map<string, Map<TitledLook, SymbolKind>>();

  constructor(store: Pick<FeatureStore, "query">) {
    this.#store = store;
  }

  /** Looks at the features of a layer again the next time. */
  forget(layer: string): void {
    this.#kinds.delete(layer);
  }

  /** Gives an entry for each of the looks, but for those that are the same or cannot be seen. */
  async entries(
    looks: readonly TitledLook[],
    request: LegendRequest,
    signal: AbortSignal,
  ): Promise<readonly LegendEntry[]> {
    const kindOf = async (titled: TitledLook) => this.#kindOf(request.layer, titled, signal);
    return legendEntries(looks, kindOf, request, signal);
  }

  /** What the first feature is that has the look. */
  async #kindOf(layer: string, titled: TitledLook, signal: AbortSignal): Promise<SymbolKind> {
    // An edit in the meantime takes this one out, so that nothing old is kept.
    const kinds = this.#kinds.get(layer) ?? new Map<TitledLook, SymbolKind>();
    this.#kinds.set(layer, kinds);
    const known = kinds.get(titled);
    if (known !== undefined) {
      return known;
    }
    // Others of the layer say what those would be that do not fit yet.
    const geometry =
      (await this.#first(layer, titled.filter, signal)) ??
      (titled.filter && (await this.#first(layer, undefined, signal)));
    const kind = geometry === undefined ? "area" : symbolKindOf(geometry);
    kinds.set(titled, kind);
    return kind;
  }

  /** The first geometry among the features that fit. */
  async #first(
    layer: string,
    filter: FeatureFilter | undefined,
    signal: AbortSignal,
  ): Promise<FeatureGeometry | undefined> {
    const { features } = await this.#store.query(
      { layer, fields: [], limit: MOST, ...(filter !== undefined && { filter }) },
      signal,
    );
    return features.find(({ geometry }) => geometry !== null)?.geometry ?? undefined;
  }
}
