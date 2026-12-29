# @map-worker/wms

WMS for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core): a WMS server that runs in a web worker, and its client. It makes no requests to WMS servers on the web.

```sh
npm install @map-worker/core @map-worker/wms
```

It has GetMap, GetCapabilities, GetFeatureInfo and GetLegendGraphic.

```ts
import { MapWorker } from "@map-worker/core";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const client = await worker.addProtocol(wms({ onLayerError: "fail", timeoutMs: 5000 }));

const squares = await worker.addPlugin<SquareContract>({
  url: "/plugins/square.js",
  options: { name: "squares", color: "#ff0000" },
});
const layers = await client.addLayers(squares);

const { image } = await client.getMap({
  layers: ["squares"],
  crs: "EPSG:3857",
  bbox: [0, 0, 1_000_000, 1_000_000], // west, south, east, north, for every CRS
  width: 256,
  height: 256,
});
```

The image is an `ImageBitmap`, or a `Blob` when there is a `format`. It is transparent, unless there is a `bgcolor` or `transparent` is `false`. A `signal` aborts the request, and `cache: false` always draws a new image.

| Option of `wms` | What it does                                                                                         | Default                 |
| --------------- | ---------------------------------------------------------------------------------------------------- | ----------------------- |
| `title`         | The title in the capabilities                                                                        | `"WMS in a web worker"` |
| `onLayerError`  | `"fail"` rejects a map with a layer that fails; `"draw-rest"` leaves it out, and says so in `failed` | `"fail"`                |
| `timeoutMs`     | How long a request can take. Each can have its own                                                   | No limit                |
| `url`           | The URL of `@map-worker/wms/server`, when that file is not found by itself                           | The file of the package |

Some bundlers put the small file of the server into a `data:` URL. A page whose Content Security Policy does not allow that for scripts needs the option `url`.

## Layers

`addLayers` adds the layers of a plugin, also those that it gets later. What only WMS can say about them goes with it, by the name of the layer:

```ts
const layers = await client.addLayers(squares, {
  capabilities: { squares: { Abstract: "Red squares" } },
});
await layers.remove(); // out of WMS: the plugin stays in the worker
```

`getCapabilities()` gives the capabilities as the types of [`@wms-ts/wms130`](https://github.com/jjwtay/wms-ts/tree/main/packages/wms130), with the layers that there are now. Events say when they have changed, and when images of these layers are not right any more:

```ts
client.on("capabilities", ({ updateSequence }) => {});
client.on("outdated", ({ layer, crs, bbox }) => {}); // ask for these images again
```

## What is at a pixel

`getFeatureInfo` takes the options of the map that is shown, with the pixel and a format. Ask through what `addLayers` gave to get the types of its contract:

```ts
const { answers } = await layers.getFeatureInfo({
  ...map,
  infoFormat: "application/geo+json",
  i: 120, // from the left
  j: 85, // from the top
});
const feature = answers[0]?.content; // a Feature, as the contract says
```

Or ask all layers of the map at once, whatever plugins they are of. WMS leaves it open what a server answers, so `content` is `unknown` here:

```ts
const { answers, failed } = await client.getFeatureInfo({ ...map, infoFormat: "text/html", i, j });
```

- **`answers`** has the topmost layer first. A layer that has nothing at the pixel is left out.
- **`queryLayers`** says which layers to ask. Without it, all are asked that can be queried.
- **`featureCount`** is passed on to the plugins, and is 1 by default.
- **`onLayerError`** applies here too, also to a layer that does not have the format: with `"draw-rest"`, it is in `failed`.
- **`signal`** aborts it, such as for the next position of the pointer. Answers are never cached.

## Legends

`getLegendGraphic` says what the symbols of a layer mean, if its plugin has a legend. With `output: "entries"` it gives the parts, for a legend that the page makes itself, with text in its own font and colors:

```ts
const { entries } = await client.getLegendGraphic({ layer: "squares", output: "entries" });
for (const { title, image } of entries) {
  addRow(image, title); // an ImageBitmap, and a text if it has one
}
```

Without it, there is one image with the symbols below each other and their titles beside them, such as to print or to save:

```ts
const { image } = await client.getLegendGraphic({ layer: "squares", format: "image/png" });
```

- **`scale`** is the denominator of the scale of the map, such as 25,000. What is not drawn at it is left out.
- **`width` and `height`** are the size of one symbol in pixels, 20 times the `pixelRatio` by default. A plugin can give symbols of another size.
- **`format`, `bgcolor` and `color`** are only for the image: an `ImageBitmap` without a `format`, transparent without a `bgcolor`, and with black text without a `color`.
- **A layer without a legend** has no entries. Asking for its image is an error with the code `OperationNotSupported`.
- **For XYZ and WMTS,** add WMS to the same worker as well, with the same plugins. The capabilities do not say which layers have a legend.

## An example of a plugin

[`examples/wms-proxy.ts`](examples/wms-proxy.ts) has the layers of a WMS server on the web, so that one map can have those and your own. It passes on what is at a pixel as the server says it. That server has to allow requests of your page (CORS). It reads XML with `@xmlez/adapter-sax`, since a worker has no `DOMParser`.
