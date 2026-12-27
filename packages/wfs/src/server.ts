/**
 * The half of WFS in the worker: a server plugin that `wfs()` has loaded. Bundlers copy this file
 * as it is, so all of it is here, and it only imports types.
 */
import type {
  ErrorData,
  FeaturePage,
  InnerLayer,
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "@map-worker/core/protocol";

import type { WfsEvent, WfsRequest } from "./internal/messages.js";
import type { FeatureCollection, FeatureType } from "./types.js";

/** `layers`, and those inside of them. */
function allOf(layers: readonly InnerLayer[]): readonly InnerLayer[] {
  return layers.flatMap((layer) => [layer, ...allOf(layer.layers ?? [])]);
}

/** Whether a layer has no features itself, such as one that only has others inside of it. */
function isWithout(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "FeaturesNotSupported";
}

function collectionOf({ features, more }: FeaturePage, offset: number): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: features.map((feature) => ({ type: "Feature", ...feature })),
    // A page without features would lead to itself.
    ...(more && features.length > 0 && { nextStartIndex: offset + features.length }),
  };
}

/** Answers the requests of WFS with the features that the plugins have. */
export default class WfsServer implements ServerPlugin<WfsRequest> {
  readonly #host: ServerHost<unknown, WfsEvent>;

  constructor(host: ServerHost<unknown, WfsEvent>) {
    this.#host = host;
  }

  checkLayers({ features, layers }: OfferedLayers): ErrorData | undefined {
    const names = layers.map(({ name }) => `"${name}"`).join(", ");
    return features === undefined
      ? {
          code: "FeaturesNotSupported",
          message: `The plugin of ${names} has no features to ask for`,
        }
      : undefined;
  }

  async onRequest(request: WfsRequest, context: RequestContext): Promise<unknown> {
    switch (request.type) {
      case "getFeatureTypes":
        return this.#host.layers().flatMap((offered) => this.#typesOf(offered));
      case "getFeature": {
        const { query } = request;
        return collectionOf(await this.#host.queryFeatures(query, context), query.offset ?? 0);
      }
      case "countFeatures":
        return this.#host.countFeatures(request.selection, context);
      case "transaction":
        return this.#host.editFeatures(request.edits, context);
    }
  }

  onLayersChanged(): void {
    this.#host.send({ type: "featureTypes" });
  }

  #typesOf({ layers, features }: OfferedLayers): readonly FeatureType[] {
    return allOf(layers).flatMap(({ name, title = name, bounds }): readonly FeatureType[] => {
      try {
        const description = this.#host.describeFeatures(name);
        const editable = features === "edit";
        return [{ ...description, name, title, ...(bounds !== undefined && { bounds }), editable }];
      } catch (error) {
        if (isWithout(error)) {
          return [];
        }
        throw error;
      }
    });
  }
}
