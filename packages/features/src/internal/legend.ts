/** Draws the symbols of a legend, with the code that draws the map. */
import type {
  FeatureFilter,
  FeatureGeometry,
  LegendEntry,
  LegendRequest,
} from "@map-worker/core/plugin";

import type { FeatureStore } from "../store-types.js";
import type { TitledLook } from "./layer-style.js";
import type { Look } from "./look.js";
import { drawShapes } from "./renderer.js";
import { writeWkb } from "./wkb.js";

/** What a symbol of a legend can be. */
export type SymbolKind = "point" | "line" | "area";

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

/** The geometry of a symbol, on a map whose units are the pixels of its image. */
function symbolOf(
  kind: SymbolKind,
  { strokeWidth }: Look,
  { width, height, pixelRatio }: LegendRequest,
): FeatureGeometry {
  const middle = height / 2;
  if (kind === "point") {
    return { type: "Point", coordinates: [width / 2, middle] };
  }
  // All of the outline is in the image, with a pixel beside it.
  const inset = Math.min((strokeWidth / 2 + 1) * pixelRatio, width / 2, middle);
  const [right, top] = [width - inset, height - inset];
  return kind === "line"
    ? {
        type: "LineString",
        coordinates: [
          [inset, middle],
          [right, middle],
        ],
      }
    : {
        type: "Polygon",
        coordinates: [
          [
            [inset, inset],
            [right, inset],
            [right, top],
            [inset, top],
            [inset, inset],
          ],
        ],
      };
}

async function draw(
  kind: SymbolKind,
  look: Look,
  request: LegendRequest,
  signal: AbortSignal,
): Promise<OffscreenCanvas> {
  const { width, height, pixelRatio } = request;
  const { wkb } = writeWkb(symbolOf(kind, look, request));
  // In this CRS, nothing is converted.
  const view = {
    crs: "EPSG:4326",
    bbox: [0, 0, width, height],
    width,
    height,
    pixelRatio,
  } as const;
  return drawShapes([{ id: "", wkb }], [look], view, signal);
}

/**
 * Draws the symbols of a legend: one for each look, but for those that are the same or cannot be
 * seen.
 *
 * @param looks - What there is to say, as {@link LayerStyle.legend} gives it.
 * @param kindOf - Says what the features are that have a look.
 * @param request - What the plugin was asked for.
 * @param signal - Stops it.
 */
export async function legendEntries(
  looks: readonly TitledLook[],
  kindOf: (titled: TitledLook) => Promise<SymbolKind>,
  request: LegendRequest,
  signal: AbortSignal,
): Promise<readonly LegendEntry[]> {
  const entries = new Map<string, LegendEntry>();
  for (const titled of looks) {
    const { look, title } = titled;
    if (look.fill !== "none" || look.stroke !== "none") {
      const kind = await kindOf(titled);
      const { fill, stroke, strokeWidth, pointRadius } = look;
      const key = JSON.stringify([title, kind, fill, stroke, strokeWidth, pointRadius]);
      if (!entries.has(key)) {
        const image = await draw(kind, look, request, signal);
        entries.set(key, { ...(title !== undefined && { title }), image });
      }
    }
  }
  return [...entries.values()];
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
