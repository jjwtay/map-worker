/**
 * The half of WMS in the worker: a server plugin that `wms()` has loaded. Bundlers copy this file
 * as it is, so all of it is here, and it only imports types.
 */
import type {
  InnerLayer,
  LegendPart,
  LegendRequest,
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "@map-worker/core/protocol";
import type { DCPType, Layer, WMSCapabilities } from "@wms-ts/wms130";

import type {
  LegendSheet,
  LegendSheetAnswer,
  WmsEvent,
  WmsRequest,
  WmsServerOptions,
} from "./internal/messages.js";
import type { AddLayersOptions } from "./types.js";

/** WMS has to have a URL for each operation. There is none, so they are empty. */
const NO_URL: DCPType = {
  kind: "DCPType",
  HTTP: {
    kind: "HTTP",
    Get: { kind: "Get", OnlineResource: { kind: "OnlineResource", href: "" } },
  },
};

/** What WMS says about a layer. Its layers inherit from each other by the same rules. */
function layerOf(layer: InnerLayer, { capabilities = {} }: AddLayersOptions): Layer {
  const { name, title = name, crs = [], styles = [], bounds, queryable, layers = [] } = layer;
  const { minScaleDenominator, maxScaleDenominator } = layer;
  return {
    ...(Object.hasOwn(capabilities, name) && capabilities[name]),
    kind: "Layer",
    Name: name,
    Title: title,
    ...(queryable !== undefined && { queryable }),
    ...(crs.length > 0 && { CRS: crs }),
    ...(bounds !== undefined && {
      EX_GeographicBoundingBox: {
        kind: "EX_GeographicBoundingBox",
        westBoundLongitude: bounds[0],
        southBoundLatitude: bounds[1],
        eastBoundLongitude: bounds[2],
        northBoundLatitude: bounds[3],
      },
    }),
    ...(styles.length > 0 && {
      Style: styles.map((style) => ({
        kind: "Style",
        Name: style.name,
        Title: style.title ?? style.name,
      })),
    }),
    ...(minScaleDenominator !== undefined && { MinScaleDenominator: minScaleDenominator }),
    ...(maxScaleDenominator !== undefined && { MaxScaleDenominator: maxScaleDenominator }),
    ...(layers.length > 0 && {
      Layer: layers.map((inner) => layerOf(inner, { capabilities })),
    }),
  };
}

function capabilitiesOf(
  title: string,
  updateSequence: number,
  offered: readonly OfferedLayers<AddLayersOptions>[],
): WMSCapabilities {
  const infoFormats = [...new Set(offered.flatMap((one) => one.infoFormats))];
  const layers = offered.flatMap((one) => one.layers.map((layer) => layerOf(layer, one.details)));
  return {
    kind: "WMS_Capabilities",
    version: "1.3.0",
    updateSequence: String(updateSequence),
    Service: {
      kind: "Service",
      Name: "WMS",
      Title: title,
      OnlineResource: { kind: "OnlineResource", href: "" },
    },
    Capability: {
      kind: "Capability",
      Request: {
        kind: "Request",
        GetCapabilities: { Format: ["text/xml"], DCPType: [NO_URL] },
        GetMap: { Format: ["image/png"], DCPType: [NO_URL] },
        ...(infoFormats.length > 0 && {
          GetFeatureInfo: { Format: infoFormats, DCPType: [NO_URL] },
        }),
      },
      Exception: { kind: "Exception", Format: ["XML"] },
      Layer: {
        kind: "Layer",
        Title: title,
        ...(layers.length > 0 && { Layer: layers }),
      },
    },
  };
}

/** In pixels of the page: the text of a legend, a line of it, and what is between two things. */
const TEXT = 12;
const LINE = 16;
const GAP = 4;

/** The symbols of a legend below each other, with their titles beside them. */
async function sheetOf(
  entries: readonly LegendPart[],
  { pixelRatio, color, bgcolor, format }: LegendSheet,
): Promise<ImageBitmap | Blob> {
  const canvas = new OffscreenCanvas(1, 1);
  const context = canvas.getContext("2d");
  if (context === null) {
    throw new Error("The browser gives no canvas to draw on");
  }
  const font = `${TEXT * pixelRatio}px system-ui, sans-serif`;
  const gap = Math.round(GAP * pixelRatio);
  context.font = font;
  const symbols = Math.max(...entries.map(({ image }) => image.width));
  const rows = entries.map(({ title = "", image }) => ({
    title,
    image,
    width: title === "" ? 0 : 2 * gap + Math.ceil(context.measureText(title).width),
    height: Math.max(image.height, title === "" ? 0 : Math.round(LINE * pixelRatio)),
  }));
  canvas.width = symbols + Math.max(...rows.map(({ width }) => width));
  canvas.height = rows.reduce((sum, { height }) => sum + height, gap * (rows.length - 1));
  if (bgcolor !== undefined) {
    context.fillStyle = bgcolor;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  // A canvas forgets these when its size changes.
  context.font = font;
  context.textBaseline = "middle";
  context.fillStyle = color;
  let top = 0;
  for (const { title, image, height } of rows) {
    context.drawImage(image, 0, top + Math.floor((height - image.height) / 2));
    context.fillText(title, symbols + 2 * gap, top + height / 2);
    top += height + gap;
  }
  return format === undefined
    ? canvas.transferToImageBitmap()
    : canvas.convertToBlob({ type: format });
}

/** Answers the requests of WMS with what the core draws. */
export default class WmsServer implements ServerPlugin<WmsRequest> {
  readonly #host: ServerHost<AddLayersOptions, WmsEvent>;
  readonly #title: string;
  #updateSequence = 0;

  constructor(host: ServerHost<AddLayersOptions, WmsEvent>, { title }: WmsServerOptions) {
    this.#host = host;
    this.#title = title;
  }

  onRequest(request: WmsRequest, context: RequestContext): unknown {
    switch (request.type) {
      case "getCapabilities":
        return capabilitiesOf(this.#title, this.#updateSequence, this.#host.layers());
      case "getMap":
        return this.#host.draw(request.map, context);
      case "getLabels":
        return this.#host.labels(request.map, context);
      case "getFeatureInfo":
        return this.#host.featureInfo(request.job, context);
      case "getLegendGraphic":
        return request.sheet === undefined
          ? this.#host.legend(request.legend, context)
          : this.#legendSheet(request.legend, request.sheet, context);
    }
  }

  async #legendSheet(
    request: LegendRequest,
    sheet: LegendSheet,
    context: RequestContext,
  ): Promise<LegendSheetAnswer> {
    const { entries } = await this.#host.legend(request, context);
    if (entries.length === 0) {
      return {};
    }
    const image = await sheetOf(entries, sheet);
    for (const entry of entries) {
      entry.image.close();
    }
    return { image };
  }

  onLayersChanged(): void {
    this.#updateSequence += 1;
    this.#host.send({ updateSequence: String(this.#updateSequence) });
  }
}
