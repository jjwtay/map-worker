# @map-worker/core

A map server that runs in a web worker. Plugins draw its layers, off the main thread, and protocols such as WMS ask for them. The core has the plugins, the drawing, the cache, cancelling and messages, and knows no protocol.

```sh
npm install @map-worker/core @map-worker/wms # or @map-worker/xyz, @map-worker/wmts or @map-worker/view
```

[Getting started](https://jjwtay.github.io/map-worker/guide/getting-started) has a whole example, with what a bundler needs. The [plan](https://github.com/jjwtay/map-worker/blob/main/PLAN.md) has what is still to come.

```ts
import { MapWorker } from "@map-worker/core";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const squares = await worker.addPlugin<SquareContract>({
  url: "/plugins/square.js",
  options: { name: "squares", color: "#ff0000" },
});

const client = await worker.addProtocol(wms());
await client.addLayers(squares);
```

A plugin is loaded once, and its layers are in the protocols that you add them to. Several protocols share its data and its images, and a message to it changes what all of them show. [`@map-worker/wms`](https://github.com/jjwtay/map-worker/tree/main/packages/wms) has the requests of WMS.

## The worker

| Option   | What it does                                                                                   | Default      |
| -------- | ---------------------------------------------------------------------------------------------- | ------------ |
| `cache`  | Where finished images are kept: see [below](#the-image-cache)                                  | 256 MiB      |
| `worker` | A `Worker` of yours that runs `@map-worker/core/server`, when that file is not found by itself | A new worker |

### Events

```ts
worker.on("outdated", ({ layer, areas }) => {}); // images of any layer are not right any more
worker.on("message", ({ from, message }) => {}); // a message of any plugin
worker.on("error", (error) => {}); // a plugin failed outside of a request
```

Each gives a function that stops listening. The client of a protocol has an `outdated` event too, only for the layers that it has. That is the one for a map that shows them.

What is outdated is in `areas`, a list of `{ crs, bbox }`. A map takes the boxes in its own CRS from it. Without any of these, all images of the layer are outdated. A plugin that only knows one area can give `crs` and `bbox` in place of `areas`.

### Messages

```ts
worker.send({ type: "camera:changed", height: 1000 }); // to every plugin
squares.send({ type: "square:color", color: "#0000ff" }); // to this one
const { area } = await squares.request({ type: "square:area" }); // to this one, which answers
squares.on("message", (message) => {}); // from this one
await squares.remove(); // from the worker, and from every protocol
```

## A layer plugin

A class that implements `LayerPlugin`. It knows no protocol: it says what layers it has, and draws them. It is the default export of a module, which the worker loads with `import()`. It runs with the rights of the page, so only load one that you trust.

```ts
import type {
  InfoRequest,
  LayerPlugin,
  MapLayer,
  PluginHost,
  PluginImage,
  PluginMessage,
  RenderRequest,
} from "@map-worker/core/plugin";
import type { Feature } from "geojson";

/** What the two sides say to each other. */
export interface SquareContract {
  options: { name: string; color: string };
  messages: { type: "square:color"; color: string };
  requests: { "square:area": { message: object; answer: { area: number } } };
  events: { type: "square:colored" };
  info: { "text/html": string; "application/geo+json": Feature };
}

export default class SquarePlugin implements LayerPlugin<SquareContract> {
  readonly infoFormats = ["text/html", "application/geo+json"] as const;
  readonly #host: PluginHost<SquareContract>;
  readonly #name: string;
  #color: string;

  constructor(host: PluginHost<SquareContract>, options: SquareContract["options"]) {
    this.#host = host;
    this.#name = options.name;
    this.#color = options.color;
  }

  layers(): readonly MapLayer[] {
    return [{ name: this.#name, title: "Squares", crs: ["EPSG:3857"], queryable: true }];
  }

  render({ width, height }: RenderRequest): PluginImage {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context !== null) {
      context.fillStyle = this.#color;
      context.fillRect(0, 0, width, height);
    }
    return canvas;
  }

  onMessage(message: PluginMessage): void {
    // Messages to every plugin come here too, so look at the type.
    if (message.type === "square:color") {
      this.#color = (message as SquareContract["messages"]).color;
      this.#host.invalidate({ layer: this.#name });
      this.#host.send({ type: "square:colored" });
    }
  }

  onRequest(): { area: number } {
    return { area: 1 };
  }

  featureInfo({ infoFormat, bbox: [west, south, east, north] }: InfoRequest): string | Feature {
    const coordinates = [(west + east) / 2, (south + north) / 2];
    return infoFormat === "text/html"
      ? `<b>${this.#name}</b>`
      : { type: "Feature", properties: {}, geometry: { type: "Point", coordinates } };
  }
}
```

- **`init`** can be there for what takes time, such as loading data, since a constructor cannot wait. The worker waits for it before it reads the layers. When it fails, so does `addPlugin`.
- **`layers`** gives a `name` and the `crs` of each layer, and optionally a `title`, `styles`, `bounds` in degrees, scale limits, whether it is `queryable`, and `layers` inside of it. Those also have the CRSs and styles of the layer around them. No two layers in a worker can have the same name.
- **`render`** gives an image of just the size that was asked for. It stays the plugin's, which can keep it to give it again.
- **`isAhead`** in what `render` gets says that nobody waits for the image yet: it is [drawn ahead](#drawing-ahead). A plugin that loads data can load what other images need first.
- **`featureInfo`** says what is at a pixel, for a layer with `queryable: true`, or gives `undefined` when there is nothing. What it gives is up to the plugin, in any format that `infoFormats` has, even one of its own. One that others know, such as `application/geo+json`, lets an application use the layer without knowing the plugin. It has to be something that can be sent from a worker, so no functions.
- **`labels`** can be there for a layer with texts that an application may want to place on its own. It gives the texts of a map as data, and `render` leaves them out when `labels` of its request is `false`. What is a part of a symbol is none of them, and stays in the image.
- **`legend`** can be there to say what the symbols of a layer mean: a list of images with a `title` each, for the `width`, `height` and `pixelRatio` of the request, and only for what is drawn at its `scaleDenominator` if it has one. Do not put the title in the image, since the page may show it as text.
- **`features`** is for protocols that ask for the data of a layer and not for images. See [Features](#features).
- **`host.invalidate`** says that images are not right any more, for a whole layer, or for `areas` with a `crs` and a `bbox` each. Images in a CRS that is not in the list are all dropped, since nothing is known about them. With only one area, `crs` and `bbox` can be there without the list.
- **`host.layersChanged`** says that `layers` gives something else now.
- **Long draws** should be in chunks, with `await yieldToMessages()` and `signal.throwIfAborted()` between them. The worker cannot do anything else in the meantime.

A plugin can also be a closure: a function that gives an object with the same methods. It can be `async`, so it does not need `init`:

```ts
import type { PluginFactory } from "@map-worker/core/plugin";

const squares: PluginFactory<SquareContract> = async (_host, { name }) => {
  const image = await createImageBitmap(await (await fetch("/square.png")).blob());
  return {
    layers: () => [{ name, title: "Squares", crs: ["EPSG:3857"] }],
    render({ width, height }) {
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext("2d")?.drawImage(image, 0, 0, width, height);
      return canvas;
    },
  };
};
export default squares;
```

A plugin can also have a half on the main thread, which hides its messages:

```ts
interface Square {
  plugin: PluginHandle<SquareContract>;
  paint: (color: string) => void;
}
const square =
  (name: string): ClientPlugin<Square> =>
  async (worker) => {
    const options = { name, color: "#ff0000" };
    const plugin = await worker.addPlugin<SquareContract>({ url: "/plugins/square.js", options });
    return { plugin, paint: (color) => plugin.send({ type: "square:color", color }) };
  };

const squares = await worker.use(square("squares"));
await client.addLayers(squares.plugin);
squares.paint("#0000ff");
```

### Features

A plugin can let protocols read and edit its features, with a `FeatureSource` as its property `features`:

```ts
import type { FeatureSource, MapFeature } from "@map-worker/core/plugin";

const towns: readonly MapFeature[] = [
  {
    id: "1",
    geometry: { type: "Point", coordinates: [5.1, 52.1] },
    properties: { people: 1000 },
  },
];

const features: FeatureSource = {
  describe: (layer) =>
    layer === "towns" ? { fields: [{ name: "people", type: "integer" }], filters: [] } : undefined,
  query: async ({ limit, offset = 0 }) => ({
    features: towns.slice(offset, offset + limit),
    more: towns.length > offset + limit,
  }),
  count: async () => towns.length,
};
```

- **`describe`** gives the fields of a layer, and the conditions that it can look for. The core refuses all others, and fields that are not there. It gives `undefined` for a layer without features.
- **`query`** and **`count`** have to heed the `ids`, the `bbox` and the `filter`, and `query` also the `fields`, `geometry` and `sortBy`. The example leaves them out. Coordinates are in degrees, longitude first.
- **`edit`** can be left out, and the features can then only be read. It makes all of the edits or none, and calls `host.invalidate` itself, with the area in the CRS of the map. An edit that has started is not stopped, also when the request takes too long.

[`@map-worker/features`](https://github.com/jjwtay/map-worker/tree/main/packages/features) has them for GeoJSON, and [`@map-worker/wfs`](https://github.com/jjwtay/map-worker/tree/main/packages/wfs) asks for them.

## The image cache

Finished images are kept, and given again for the same request, whatever the protocol that asks. When the same request comes while its image is still being drawn, both get the one drawing. An image that misses a layer is not kept.

```ts
new MapWorker(); // up to 256 MiB, and drops what was used longest ago
new MapWorker({ cache: { maxBytes: 64_000_000 } });
new MapWorker({ cache: { maxBytes: 64_000_000, maxAheadBytes: 32_000_000 } }); // see below
new MapWorker({ cache: { url: "/my-cache.js", options: {} } }); // your own
new MapWorker({ cache: false }); // none

await client.getMap({ ...map, cache: false }); // always draws its own
```

An image takes 4 bytes for each pixel, so 256 MiB are about 1000 images of 256 × 256, or 32 of 1920 × 1080.

A protocol can [draw images ahead](#drawing-ahead), before anybody asks for them. Until somebody does, they take `maxAheadBytes` at most, which is a quarter of `maxBytes` unless you set it.

When a plugin calls `host.invalidate`, the images of that area are dropped, and the page gets an `outdated` event at once, for each call. Nothing is held back or merged. A plugin does well to call it only as often as it makes sense for its data, and an app to throttle or debounce what it asks for again. Ask for a layer that changes often in a map of its own, so that the others do not have to be drawn with it.

### Your own cache

A class that implements `ImageCache`, as the default export of a module, or a function that makes one. It only keeps images: the server decides which are still right, and deletes the others. A `Map` would do. This one uses the package [`lru-cache`](https://www.npmjs.com/package/lru-cache):

```ts
import type { CachedImage } from "@map-worker/core/plugin";
import { LRUCache } from "lru-cache";

export default class MyCache extends LRUCache<string, CachedImage> {
  constructor() {
    super({
      maxSize: 64_000_000,
      sizeCalculation: ({ bytes }) => bytes,
      dispose: ({ image }) => {
        if (image instanceof ImageBitmap) image.close(); // frees its memory at once
      },
    });
  }
}
```

An image that was drawn ahead has `isAhead: true`. How many of these are kept is up to your cache, which can also treat them as all others. The server only calls `get` when somebody asks for an image, so that is when one is needed after all.

It has to answer at once, and not with a promise. Maps do not wait for it to load. When it cannot be loaded or throws an error, the page gets an `error` event with the code `CacheFailed`, and maps are drawn without a cache from then on.

## A protocol

`@map-worker/core/protocol` has the types for a protocol of your own, and two checks. **They can change** until WMS, XYZ and WMTS work with them. A protocol has two halves:

- A `Protocol` for the page, with the URL of the other half, and `connect`, which makes the typed client of a `ProtocolLink`.
- A `ServerPlugin` for the worker: a class whose `onRequest` turns a request into layers, a CRS, a box and a size, and gives these to `host.draw` or `host.featureInfo`. `host.labels` gives the texts of a map as data, and `host.legend` the legend of a layer. For the features themselves, there are `host.describeFeatures`, `queryFeatures`, `countFeatures` and `editFeatures`. It only reaches the layers that were added to it, and can refuse some with `checkLayers`. Bundlers copy its module as it is, so it must not import anything but types.

Check the options of a request on the page, before it is sent. `checkDrawOptions` does it for what every map has: `layers`, `styles`, `pixelRatio` and `bgcolor`. `checkInfoOptions` does it for `queryLayers` and `featureCount`. Both throw a `RangeError` that says what is wrong:

```ts
import { checkDrawOptions } from "@map-worker/core/protocol";

checkDrawOptions({ layers: ["roads"], pixelRatio: 0 }); // RangeError: pixelRatio has to be more than 0, got 0
```

### Drawing ahead

`host.drawLater` draws images into the cache that may be asked for soon, such as the tiles around those on the screen:

```ts
const drop = this.#host.drawLater(neighbours); // the same options as for `host.draw`
drop(); // forgets those that are not drawn yet
```

It draws one image at a time, and only after the page has asked for nothing for 100 milliseconds. A request stops it, unless it is for the image that is being drawn, and it goes on afterwards. A layer plugin that does not [yield](#a-layer-plugin) cannot be stopped, so a request can then wait for one such image. Call `host.draw` before you wait for anything else, or the request cannot join the image that is being drawn. At most 1000 images wait to be drawn.

## Errors

What goes wrong in the worker is a `MapWorkerError`, with a `code` such as `LayerNotDefined`, `InvalidCRS`, `PluginFailed` or `Timeout`, and the `layer` that it is about.

## Browsers

It needs `OffscreenCanvas`, which Safari has since 16.4. The tests run in Chromium, Firefox and WebKit, the engine of Safari.
