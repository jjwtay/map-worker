import type { RequestContext, ServerHost, ServerPlugin } from "@map-worker/core/protocol";

import type { AskRequest } from "./ask-client.js";

/** A small protocol that gives everything about features to the core. */
export default class Ask implements ServerPlugin<AskRequest> {
  readonly #host: ServerHost;

  constructor(host: ServerHost) {
    this.#host = host;
  }

  onRequest(request: AskRequest, context: RequestContext): unknown {
    switch (request.type) {
      case "offered":
        return this.#host.layers();
      case "describe":
        return this.#host.describeFeatures(request.layer);
      case "query":
        return this.#host.queryFeatures(request.query, context);
      case "count":
        return this.#host.countFeatures(request.selection, context);
      case "edit":
        return this.#host.editFeatures(request.edits, context);
    }
  }
}
