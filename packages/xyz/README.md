# @map-worker/xyz

XYZ tiles for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core): plugins draw them in a web worker, and what was drawn once comes from a cache.

```sh
npm install @map-worker/core @map-worker/xyz
```

```ts
import { MapWorker } from "@map-worker/core";
import { xyz } from "@map-worker/xyz";

const worker = new MapWorker();
const districts = await worker.addPlugin({ url: "/plugins/districts.js" });

const client = await worker.addProtocol(xyz());
await client.addLayers(districts);

const image = await client.getTile({
  layer: "districts",
  z: 5,
  x: 16,
  y: 10,
  pixelRatio: devicePixelRatio,
});
```

The image is an `ImageBitmap`, or a `Blob` when there is a `format`. With a `pixelRatio` of 2, a tile of 256 pixels is an image of 512, like `@2x` in the URLs of others. A `signal` aborts the request, such as when the map has moved on.

Several layers can be in one image, the first at the bottom. When one of them fails, so does the tile:

```ts
await client.getTile({ layers: ["districts", "cities"], z: 5, x: 16, y: 10 });
```

`z` is the zoom of all maps on the web, wherever the grid starts. In a grid that is not in web mercator, it is the position of the level, from 0. `{ level, column, row }` works too, with the name of the level.

A tile that the grid does not have is a `RangeError`, so ask for none beyond its edge.

| Option of `xyz` | What it does                                                               | Default                 |
| --------------- | -------------------------------------------------------------------------- | ----------------------- |
| `grid`          | The grid of the tiles                                                      | Web mercator            |
| `timeoutMs`     | How long a tile can take. Each can have its own                            | No limit                |
| `url`           | The URL of `@map-worker/xyz/server`, when that file is not found by itself | The file of the package |

Some bundlers put the small file of the server into a `data:` URL. A page whose Content Security Policy does not allow that for scripts needs the option `url`.

When a plugin has changed, an event says which tiles to ask for again. It is only about the layers that were added to this client:

```ts
client.on("outdated", ({ layer, crs, bbox }) => {});
```

## Other grids

Any grid of [`@wmts-ts/grid`](https://github.com/jjwtay/wmts-ts/tree/main/packages/grid) works, also one of your own. Add the protocol once for each grid. They share the plugins and the cache, so going back to a projection does not draw its tiles again:

```ts
import { nasaArctic } from "@wmts-ts/grid";

const polar = await worker.addProtocol(xyz({ grid: nasaArctic }));
await polar.addLayers(districts);
```

`addLayers` is refused when no layer of the plugin has the CRS of the grid.

## What is at a pixel

XYZ has no request for it. [`@map-worker/wmts`](https://github.com/jjwtay/map-worker/tree/main/packages/wmts) has one, for the same tiles. Or add the same plugin to [`@map-worker/wms`](https://github.com/jjwtay/map-worker/tree/main/packages/wms) as well, and use its `getFeatureInfo`. The plugin is still loaded only once.
