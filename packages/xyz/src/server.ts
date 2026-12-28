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

import type { Around, TileRequest } from "./internal/messages.js";
import type { XyzServerOptions } from "./internal/server-options.js";

/** How many requests are remembered, to drop the tiles around them when the map is zoomed. */
const MOST_REMEMBERED = 1000;

/** The tiles around one that wait to be drawn. */
interface Ahead {
  /** The same for tiles of the same layers that are drawn in the same way. */
  readonly key: string;
  readonly level: string;
  readonly drop: () => void;
}

/** The CRSs of `layers`, and of those inside of them. */
function crsOf(layers: readonly InnerLayer[]): readonly string[] {
  return layers.flatMap(({ crs = [], layers: inner = [] }) => [...crs, ...crsOf(inner)]);
}

/** Draws tiles, and only has plugins that can be drawn in the CRS of its grid. */
export default class XyzServer implements ServerPlugin<TileRequest> {
  readonly #host: ServerHost;
  readonly #options: XyzServerOptions;
  #ahead: readonly Ahead[] = [];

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

  onRequest({ map, around }: TileRequest, context: RequestContext): Promise<DrawAnswer> {
    if (around !== undefined) {
      this.#drawAhead(map, around);
    }
    return this.#host.draw(map, context);
  }

  /** Has the tiles around one drawn, and forgets those of the level that was shown before. */
  #drawAhead(map: DrawOptions, { level, boxes }: Around): void {
    const { bbox: _bbox, width: _width, height: _height, ...options } = map;
    const key = JSON.stringify(options);
    const isLeft = (ahead: Ahead): boolean => ahead.key === key && ahead.level !== level;
    for (const { drop } of this.#ahead.filter(isLeft)) {
      drop();
    }
    const drop = this.#host.drawLater(boxes.map((bbox) => ({ ...map, bbox })));
    const others = this.#ahead.filter((ahead) => !isLeft(ahead));
    this.#ahead = [...others, { key, level, drop }].slice(-MOST_REMEMBERED);
  }
}
