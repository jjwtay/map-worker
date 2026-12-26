/**
 * The half of WMTS in the worker: a server plugin that `wmts()` has loaded. Bundlers copy this
 * file as it is, so it only imports types. The page turns a tile into its box, and writes the
 * capabilities.
 */
import type {
  ErrorData,
  InnerLayer,
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "@map-worker/core/protocol";

import type { LayerDetails, WmtsEvent, WmtsRequest } from "./internal/messages.js";

/** `layers`, and those inside of them. */
function allOf(layers: readonly InnerLayer[]): readonly InnerLayer[] {
  return layers.flatMap((layer) => [layer, ...allOf(layer.layers ?? [])]);
}

/** Answers the requests of WMTS with what the core draws. */
export default class WmtsServer implements ServerPlugin<WmtsRequest> {
  readonly #host: ServerHost<LayerDetails, WmtsEvent>;
  #updateSequence = 0;

  constructor(host: ServerHost<LayerDetails, WmtsEvent>) {
    this.#host = host;
  }

  checkLayers({ layers, details }: OfferedLayers): ErrorData | undefined {
    // The page always sends these.
    const { grids } = details as LayerDetails;
    const known = new Set(allOf(layers).flatMap(({ crs = [] }) => crs));
    // A plugin without layers can get them later.
    if (layers.length === 0 || grids.some(({ crs }) => known.has(crs))) {
      return undefined;
    }
    const ofGrids = grids.map(({ id, crs }) => `"${id}" has ${crs}`).join(", ");
    const message = `The layers of the plugin have ${[...known].join(", ")}, and of the grids ${ofGrids}: give addLayers() grids for them`;
    return { code: "InvalidCRS", message };
  }

  onRequest(request: WmtsRequest, context: RequestContext): unknown {
    switch (request.type) {
      case "getOffered":
        return { updateSequence: String(this.#updateSequence), offered: this.#host.layers() };
      case "getTile":
        return (
          this.#refuse(request.grid, request.map.layers) ?? this.#host.draw(request.map, context)
        );
      case "getFeatureInfo": {
        const { grid, job } = request;
        const refused = this.#refuse(grid, job.layers, job.plugin);
        return refused ?? this.#host.featureInfo(job, context);
      }
    }
  }

  onLayersChanged(): void {
    this.#updateSequence += 1;
    this.#host.send({
      updateSequence: String(this.#updateSequence),
      plugins: this.#host.layers().map(({ plugin }) => plugin),
    });
  }

  /** Why a layer cannot be asked for in a grid. The core says it for a layer that is not there. */
  #refuse(
    grid: string,
    names: readonly string[],
    plugin?: number,
  ): { readonly refused: ErrorData } | undefined {
    for (const offered of this.#host.layers()) {
      const { grids } = offered.details;
      const isAsked = plugin === undefined || plugin === offered.plugin;
      if (isAsked && !grids.some(({ id }) => id === grid)) {
        const layer = allOf(offered.layers).find(({ name }) => names.includes(name))?.name;
        if (layer !== undefined) {
          const others = grids.map(({ id }) => `"${id}"`).join(", ");
          const message = `The layer "${layer}" is not in the grid "${grid}", but in ${others}`;
          return { refused: { code: "InvalidCRS", message, layer } };
        }
      }
    }
    return undefined;
  }
}
