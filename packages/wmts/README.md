# @map-worker/wmts

WMTS for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core): plugins draw tiles in a web worker, in one or more grids, with capabilities and what is at a pixel.

```sh
npm install @map-worker/core @map-worker/wmts
```

```ts
import { MapWorker } from "@map-worker/core";
import { wmts } from "@map-worker/wmts";

const worker = new MapWorker();
const districts = await worker.addPlugin({ url: "/plugins/districts.js" });

const client = await worker.addProtocol(wmts({ title: "Districts" }));
const layers = await client.addLayers(districts);

const image = await client.getTile({
  layer: "districts",
  z: 5,
  x: 16,
  y: 10,
  pixelRatio: devicePixelRatio,
});
```

The image is an `ImageBitmap`, or a `Blob` when there is a `format`. The options are those of [`@map-worker/xyz`](https://github.com/jjwtay/map-worker/tree/main/packages/xyz), which is enough for tiles in one grid without the rest. Both share the cache.

| Option of `wmts` | What it does                                                                | Default                  |
| ---------------- | --------------------------------------------------------------------------- | ------------------------ |
| `title`          | The title of the service in the capabilities                                | `"WMTS in a web worker"` |
| `timeoutMs`      | How long a request can take. Each can have its own                          | No limit                 |
| `drawAhead`      | Whether to draw the tiles around ahead: see [below](#drawing-ahead)         | `false`                  |
| `url`            | The URL of `@map-worker/wmts/server`, when that file is not found by itself | The file of the package  |

Some bundlers put the small file of the server into a `data:` URL. A page whose Content Security Policy does not allow that for scripts needs the option `url`.

## Drawing ahead

With `drawAhead: true`, the worker also draws the up to eight tiles around each one that is asked for, while the page asks for nothing. They are then in the cache when the map is moved:

```ts
const client = await worker.addProtocol(wmts({ drawAhead: true }));
```

- **It costs** processor time and battery for tiles that may never be seen, about as many again as are on the screen. A plugin that loads data for its tiles loads more of it.
- **It needs the cache,** and only takes [a part of it](https://github.com/jjwtay/map-worker/tree/main/packages/core#the-image-cache). An application that asks for many layers on their own, on a screen with many pixels, can need a larger one.
- **Requests come first,** but a plugin that does not yield while it draws cannot be stopped. A request can then wait for one image.
- **Zooming** drops the tiles that are not drawn yet. Those of other levels are not drawn ahead.
- **Leave it off for a layer that changes all the time,** since the tiles around the screen would be drawn again after each change.

## Grids

Layers are in web mercator unless you say otherwise. `grids` takes any of [`@wmts-ts/grid`](https://jjwtay.github.io/wmts-ts/packages/grid), also one of your own, or one that `@wmts-ts/parser` has read from a server:

```ts
import { nasaArctic, webMercatorQuad } from "@wmts-ts/grid";

await client.addLayers(districts, { grids: [webMercatorQuad, nasaArctic] });

await client.getTile({ layer: "districts", grid: nasaArctic.id, z: 2, x: 3, y: 1 });
```

- `grid` can be left out as long as all layers of the client have the same one.
- Each layer is in the grids whose CRS it has. `addLayers` is refused when that is none for all of them.
- A tile is `{ z, x, y }` or `{ level, column, row }`, with the name of the level. In web mercator `z` is the zoom of all maps on the web, wherever the grid starts. In other grids it is the position of the level, from 0. The first level of UTM is called `"1"`, so `z: 0` is that one.
- A tile that the grid does not have is a `RangeError`, so ask for none beyond its edge.

## What is at a pixel

`addLayers` gives a `getFeatureInfo` with the types that the plugin has for its answers. It takes the options of the tile that is shown, with the pixel:

```ts
const answers = await layers.getFeatureInfo({
  layer: "districts",
  z: 5,
  x: 16,
  y: 10,
  infoFormat: "application/json",
  i: 120, // from the left of the tile
  j: 80, // from its top
});
```

`i` and `j` are pixels of the tile size of the grid, as on the page, whatever the `pixelRatio`. That of the client asks the layers of all plugins, and its answers are `unknown`.

## Capabilities

`getCapabilities` gives the document as an object, with the types of [`@wmts-ts/wmts100`](https://jjwtay.github.io/wmts-ts/packages/wmts100). What a plugin does not know, you can add:

```ts
await client.addLayers(districts, {
  capabilities: { districts: { Abstract: [{ value: "Since 2020" }] } },
});

const capabilities = await client.getCapabilities();
```

There are no URLs in it, since nothing is asked for over the network. `buildCapabilities` of [`@wmts-ts/parser`](https://jjwtay.github.io/wmts-ts/packages/parser) writes it as XML.

For a grid whose CRS is not of EPSG, say how it is written: `getCapabilities({ crs: { "MY:1": { axisOrder: "east-north", metersPerUnit: 1 } } })`. `EPSG:32661` and `EPSG:32761` need it as well, with `axisOrder: "north-east"`. Tiles do not need it.

## Events

```ts
// Ask for these tiles again.
client.on("outdated", ({ layer, areas }) => {});
// There are other layers, styles or grids.
client.on("capabilities", ({ updateSequence }) => {});
```

## A WMTS server as a plugin

[`examples/wmts-proxy.ts`](examples/wmts-proxy.ts) has the layers of a WMTS server on the web, so that one image can have those and your own. It puts tiles together for any other box, so WMS and other grids work with it too. That server has to allow requests of your page (CORS). It reads XML with `@xmlez/adapter-sax`, since a worker has no `DOMParser`.
