/**
 * The half of XYZ in the worker: a server plugin that `xyz()` has loaded. Bundlers copy this file
 * as it is, so it only imports types. The page turns a tile into its box.
 */
import type {
  DrawAnswer,
  DrawOptions,
  ErrorData,
  InnerLayer,
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "@map-worker/core/protocol";

import type { XyzServerOptions } from "./internal/server-options.js";

/** The CRSs of `layers`, and of those inside of them. */
function crsOf(layers: readonly InnerLayer[]): readonly string[] {
  return layers.flatMap(({ crs = [], layers: inner = [] }) => [...crs, ...crsOf(inner)]);
}

/** Draws tiles, and only has plugins that can be drawn in the CRS of its grid. */
export default class XyzServer implements ServerPlugin<DrawOptions> {
  readonly #host: ServerHost;
  readonly #options: XyzServerOptions;

  constructor(host: ServerHost, options: XyzServerOptions) {
    this.#host = host;
    this.#options = options;
  }

  checkLayers({ layers }: OfferedLayers): ErrorData | undefined {
    const { grid, crs } = this.#options;
    const known = new Set(crsOf(layers));
    // A plugin without layers can get them later.
    if (layers.length === 0 || known.has(crs)) {
      return undefined;
    }
    const message = `The layers of the plugin have ${[...known].join(", ")}, and the grid "${grid}" has ${crs}: give xyz() a grid for them`;
    return { code: "InvalidCRS", message };
  }

  onRequest(request: DrawOptions, context: RequestContext): Promise<DrawAnswer> {
    return this.#host.draw(request, context);
  }
}
