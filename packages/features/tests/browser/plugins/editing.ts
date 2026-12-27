import type { FeatureEdit, RequestContext, ServerHost } from "@map-worker/core/protocol";

/** A protocol that only edits. */
export default class Editing {
  readonly #host: ServerHost;

  constructor(host: ServerHost) {
    this.#host = host;
  }

  onRequest(edits: readonly FeatureEdit[], context: RequestContext): unknown {
    return this.#host.editFeatures(edits, context);
  }
}
