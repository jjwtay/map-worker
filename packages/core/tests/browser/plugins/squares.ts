import type {
  ErrorData,
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "@map-worker/core/protocol";

import type { SquareRequest, SquaresOptions } from "./squares-client.js";

/** The square of a layer with a number. */
const imageOf = (layer: string, square: number) =>
  ({
    layers: [layer],
    crs: "EPSG:3857",
    bbox: [square * 100, 0, square * 100 + 100, 100],
    width: 10,
    height: 10,
  }) as const;

/** A small protocol: squares of 100 × 100 with a number, which count to the east. */
export default class Squares implements ServerPlugin<SquareRequest> {
  readonly #host: ServerHost;
  readonly #options: SquaresOptions;
  readonly #drops: (() => void)[] = [];

  constructor(host: ServerHost, options: SquaresOptions) {
    this.#host = host;
    this.#options = options;
  }

  async init(): Promise<void> {
    if (this.#options.fails === "init") throw new Error("no squares");
  }

  checkLayers({ layers, details }: OfferedLayers): ErrorData | undefined {
    return this.#options.fails === "check" && details === undefined
      ? { code: "InvalidLayer", message: `no details for ${layers[0]?.name}` }
      : undefined;
  }

  onRequest(request: SquareRequest, context: RequestContext): unknown {
    if (request.type === "layers") return this.#host.layers();
    if (request.type === "drop") {
      for (const drop of this.#drops) drop();
      return undefined;
    }
    if (request.type === "later") {
      const { layer, squares } = request;
      this.#drops.push(this.#host.drawLater(squares.map((square) => imageOf(layer, square))));
      return undefined;
    }
    const image = imageOf(request.layer, request.square);
    return request.type === "draw"
      ? this.#host.draw(image, context)
      : this.#host.featureInfo({ ...image, infoFormat: "text/plain", i: 1, j: 2 }, context);
  }

  onLayersChanged(): void {
    if (this.#options.fails === "layers") throw new Error("too many");
    this.#host.send(this.#host.layers().flatMap(({ layers }) => layers.map(({ name }) => name)));
  }
}
