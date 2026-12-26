/**
 * The half of a view in the worker: a server plugin that `view()` has loaded. Bundlers copy this
 * file as it is, so it only imports types. The page sends the camera to the layer plugins itself.
 */
import type {
  DrawAnswer,
  ErrorData,
  InnerLayer,
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "@map-worker/core/protocol";

import type { ViewRequest } from "./internal/view-request.js";

/** The same as `SCREEN`, which cannot be imported here. */
const CRS = "SCREEN";

/** The CRSs of `layers`, and of those inside of them. */
function crsOf(layers: readonly InnerLayer[]): readonly string[] {
  return layers.flatMap(({ crs = [], layers: inner = [] }) => [...crs, ...crsOf(inner)]);
}

/** Draws views, and only has plugins that can draw for a camera. */
export default class ViewServer implements ServerPlugin<ViewRequest> {
  readonly #host: ServerHost;

  constructor(host: ServerHost) {
    this.#host = host;
  }

  checkLayers({ layers }: OfferedLayers): ErrorData | undefined {
    const known = new Set(crsOf(layers));
    // A plugin without layers can get them later.
    if (layers.length === 0 || known.has(CRS)) {
      return undefined;
    }
    const message = `The layers of the plugin have ${[...known].join(", ")}: one that draws for a camera has the CRS "${CRS}"`;
    return { code: "InvalidCRS", message };
  }

  onRequest(request: ViewRequest, context: RequestContext): Promise<DrawAnswer> {
    // The core does not know the camera, so it cannot tell two images apart.
    return this.#host.draw({ ...request, cache: false }, context);
  }
}
