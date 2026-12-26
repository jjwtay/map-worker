/**
 * An example of a plugin: a proxy for a WMTS 1.0.0 server on the web. Its layers can then be
 * drawn in one image with those of other plugins, and asked for with any protocol: for a box that
 * is not a tile of the server, it puts tiles together. The server has to allow requests of your
 * page (CORS).
 *
 * To use it, build it as a module of its own, with the packages that it imports.
 */
import type {
  InfoRequest,
  LayerPlugin,
  MapLayer,
  PluginContract,
  PluginHost,
  PluginImage,
  RenderRequest,
} from "@map-worker/core/plugin";
import { type LevelTile, tileBox, type TileGrid, type TileLevel } from "@wmts-ts/grid";
import {
  layersOf,
  parseCapabilities,
  parseException,
  tileGridOf,
  tileSourceOf,
  UnknownCrsError,
} from "@wmts-ts/parser";
import { getFeatureInfoUrl, getTileUrl } from "@wmts-ts/request";
import type { Capabilities, Layer } from "@wmts-ts/wmts100";
// `DOMParser` is not there in a worker.
import { saxAdapter as adapter } from "@xmlez/adapter-sax";

export interface WmtsProxyContract extends PluginContract {
  readonly options: {
    /** The URL of the capabilities, such as one that ends in `/1.0.0/WMTSCapabilities.xml`. */
    readonly url: string;
    /** Is put before the name of each layer, so that it is not that of another plugin. */
    readonly prefix?: string;
  };
  /** In any format of the server, the text that it gives. `@wms-ts/feature-info` reads GML. */
  readonly info: Readonly<Record<string, string>>;
}

/** What the server says went wrong, which is not always XML. */
function exceptionOf(status: number, text: string): Error {
  try {
    const said = parseException(text, adapter).flatMap(({ texts }) => texts);
    return new Error(said.join("; "));
  } catch {
    return new Error(`the server answered with status ${status}`);
  }
}

async function get(url: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, signal === undefined ? {} : { signal });
  if (!response.ok) {
    throw exceptionOf(response.status, await response.text());
  }
  return response;
}

async function getImage(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const response = await get(url, signal);
  if (response.headers.get("content-type")?.startsWith("image/") !== true) {
    throw exceptionOf(response.status, await response.text());
  }
  return createImageBitmap(await response.blob());
}

/** The grids of the server by their name, without those whose CRS nobody knows. */
function gridsOf(capabilities: Capabilities): ReadonlyMap<string, TileGrid> {
  const names = (capabilities.Contents?.TileMatrixSet ?? []).flatMap(
    ({ Identifier }) => Identifier?.value ?? [],
  );
  return new Map(
    names.flatMap((name) => {
      try {
        return [[name, tileGridOf(capabilities, name)] as const];
      } catch (error) {
        if (error instanceof UnknownCrsError) {
          return [];
        }
        throw error;
      }
    }),
  );
}

/** The level whose pixels are not larger than asked for, or else the one with the smallest. */
function levelFor({ levels }: TileGrid, resolution: number): TileLevel | undefined {
  // A little larger is fine, since servers round their scales.
  return levels.find((level) => level.resolution <= resolution * 1.01) ?? levels.at(-1);
}

/** The whole numbers of the tiles between two positions, of `count` tiles. */
function range(from: number, to: number, count: number): readonly number[] {
  // Less than a hundredth of a tile is the noise of floating point.
  const first = Math.max(0, Math.floor(from + 0.01));
  const last = Math.min(count, Math.ceil(to - 0.01));
  return Array.from({ length: Math.max(0, last - first) }, (_, index) => first + index);
}

/** The tiles of a level that a box touches. */
function tilesIn(level: TileLevel, [west, south, east, north]: RenderRequest["bbox"]): LevelTile[] {
  const { id, corner, resolution, tileSize, size } = level;
  const [width, height] = [tileSize[0] * resolution, tileSize[1] * resolution];
  const columns = range((west - corner[0]) / width, (east - corner[0]) / width, size[0]);
  const rows = range((corner[1] - north) / height, (corner[1] - south) / height, size[1]);
  return rows.flatMap((row) => columns.map((column) => ({ level: id, column, row })));
}

export default class WmtsProxy implements LayerPlugin<WmtsProxyContract> {
  readonly #url: string;
  readonly #prefix: string;
  #capabilities: Capabilities | undefined;
  #grids: ReadonlyMap<string, TileGrid> = new Map();
  #layers: readonly Layer[] = [];

  constructor(
    _host: PluginHost<WmtsProxyContract>,
    { url, prefix = "" }: WmtsProxyContract["options"],
  ) {
    this.#url = url;
    this.#prefix = prefix;
  }

  /** Asks the server what it has. */
  async init(): Promise<void> {
    const capabilities = parseCapabilities(await (await get(this.#url)).text(), adapter);
    this.#capabilities = capabilities;
    this.#grids = gridsOf(capabilities);
    // A layer that is only in grids that nobody knows cannot be drawn.
    this.#layers = layersOf(capabilities).filter((layer) => this.#gridsOf(layer).length > 0);
  }

  get infoFormats(): readonly string[] {
    return [...new Set(this.#layers.flatMap(({ InfoFormat = [] }) => InfoFormat))];
  }

  layers(): readonly MapLayer[] {
    return this.#layers.map((layer) => {
      const name = this.#prefix + layer.Identifier.value;
      const box = layer.BoundingBox?.find(({ kind }) => kind === "WGS84BoundingBox");
      const [west, south] = box?.LowerCorner ?? [];
      const [east, north] = box?.UpperCorner ?? [];
      return {
        name,
        title: layer.Title?.[0]?.value ?? name,
        crs: [...new Set(this.#gridsOf(layer).map(({ crs }) => crs))],
        // A style without a name is the default one, which needs no name to ask for it.
        styles: layer.Style.filter(({ Identifier }) => Identifier.value !== "").map(
          ({ Identifier: { value }, Title }) => ({
            name: value,
            title: Title?.[0]?.value ?? value,
          }),
        ),
        queryable: (layer.InfoFormat ?? []).length > 0,
        ...(west !== undefined &&
          south !== undefined &&
          east !== undefined &&
          north !== undefined && { bounds: [west, south, east, north] }),
      };
    });
  }

  async render(request: RenderRequest, signal: AbortSignal): Promise<PluginImage> {
    const { bbox, width, height } = request;
    const source = this.#sourceOf(request);
    const [west, south, east, north] = bbox;
    const level = levelFor(source.grid, (east - west) / width);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (level === undefined || context === null) {
      return canvas;
    }
    const x = (value: number): number => Math.round(((value - west) / (east - west)) * width);
    const y = (value: number): number => Math.round(((north - value) / (north - south)) * height);
    await Promise.all(
      tilesIn(level, bbox).map(async (tile) => {
        const url = getTileUrl(source, tile);
        // The layer does not have all tiles of the grid.
        if (url === undefined) {
          return;
        }
        const image = await getImage(url, signal);
        const box = tileBox(source.grid, tile);
        // Edges on whole pixels leave no gap between two tiles.
        const [left, top] = [x(box[0]), y(box[3])];
        context.drawImage(image, left, top, x(box[2]) - left, y(box[1]) - top);
        image.close();
      }),
    );
    return canvas;
  }

  async featureInfo(request: InfoRequest, signal: AbortSignal): Promise<string | undefined> {
    const { bbox, width, height, infoFormat, i, j, featureCount: _featureCount } = request;
    const source = this.#sourceOf(request);
    const [west, south, east, north] = bbox;
    const level = levelFor(source.grid, (east - west) / width);
    if (level === undefined) {
      return undefined;
    }
    const { id, corner, resolution, tileSize } = level;
    // The middle of the pixel, in pixels of the level.
    const x = (west + ((i + 0.5) / width) * (east - west) - corner[0]) / resolution;
    const y = (corner[1] - north + ((j + 0.5) / height) * (north - south)) / resolution;
    const tile = {
      level: id,
      column: Math.floor(x / tileSize[0]),
      row: Math.floor(y / tileSize[1]),
    };
    const url = getFeatureInfoUrl(source, {
      tile,
      i: Math.floor(x - tile.column * tileSize[0]),
      j: Math.floor(y - tile.row * tileSize[1]),
      infoFormat,
    });
    return url === undefined ? undefined : (await get(url, signal)).text();
  }

  /** The grids of a layer that are known. */
  #gridsOf({ TileMatrixSetLink }: Layer): readonly TileGrid[] {
    return TileMatrixSetLink.flatMap((link) => this.#grids.get(link.TileMatrixSet) ?? []);
  }

  /** How to ask the server, which knows the layer without the prefix. */
  #sourceOf({ layer: name, style, crs }: RenderRequest) {
    const id = name.slice(this.#prefix.length);
    const layer = this.#layers.find(({ Identifier }) => Identifier.value === id);
    const grid = layer && this.#gridsOf(layer).find((one) => one.crs === crs);
    if (this.#capabilities === undefined || grid === undefined) {
      throw new Error(`the server does not have it in ${crs}`);
    }
    const options = { grid, ...(style !== undefined && { style }) };
    return tileSourceOf(this.#capabilities, id, options);
  }
}
