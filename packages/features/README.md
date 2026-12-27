# @map-worker/features

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that has the polygons, lines and points of your map. It loads GeoJSON in the web worker, draws it, says what is at a pixel, and lets protocols query and edit it.

```sh
npm install @map-worker/core @map-worker/features @map-worker/wms
```

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/features.ts
export { default } from "@map-worker/features/plugin";
```

```ts
import { MapWorker } from "@map-worker/core";
import { features } from "@map-worker/features";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const map = await worker.use(
  features({
    url: "/features.js",
    layers: [
      { name: "parcels", data: "/parcels.geojson" },
      { name: "towns", data: towns, style: { fill: "white", stroke: "black", pointRadius: 7 } },
    ],
  }),
);

const client = await worker.addProtocol(wms());
const layers = await client.addLayers(map);
const { image } = await client.getMap({
  layers: ["parcels", "towns"],
  crs: "EPSG:3857",
  bbox: [500_000, 6_800_000, 510_000, 6_810_000],
  width: 1024,
  height: 1024,
});
```

It knows no protocol, so XYZ and WMTS work as well.

## Layers

| Option   | What it is                                                                                     | Default                |
| -------- | ---------------------------------------------------------------------------------------------- | ---------------------- |
| `name`   | What the layer is asked for with                                                               |                        |
| `title`  | Its title for people                                                                           | The name               |
| `data`   | A `FeatureCollection`, or the URL of one, which the worker loads                               | No features            |
| `fields` | The names and types of the properties. Others are left out, and wrong values are an error      | Those that `data` has  |
| `style`  | `fill`, `stroke`, `strokeWidth` and `pointRadius`, in pixels of the page. `"none"` is no color | Blue, half transparent |

- **Coordinates are in degrees,** longitude first, as GeoJSON has them. Heights are left out. Layers can be drawn in `EPSG:3857` and `EPSG:4326`.
- **Features without an `id` get a number.** Two with the same `id` in a layer are an error, and so is a `GeometryCollection`.
- **Without `fields`,** a property whose values are of several types, or are objects or lists, becomes text.
- **What was added first is at the bottom.**

## What is at a pixel

`getFeatureInfo` of WMS and WMTS gives the features there as GeoJSON, the topmost first. A click can be 3 pixels off:

```ts
const { answers } = await layers.getFeatureInfo({
  ...map,
  infoFormat: "application/geo+json",
  i: 200,
  j: 100,
  featureCount: 10,
});
answers[0]?.content.features[0]?.properties;
```

## Queries and edits

The plugin has the [`features`](https://jjwtay.github.io/map-worker/packages/core#features) of the core, so every protocol that asks for features can query and edit its layers. After an edit, the images of that area are outdated, and the page hears of it. No protocol of this repository does so yet: WFS is [planned](https://github.com/jjwtay/map-worker/blob/main/WFSPLAN.md).

## The store

Features are kept in memory: they are gone when the worker ends. It finds them by id, by box, with comparisons, `like` and `isNull`, and combines these with `and`, `or` and `not`, with `null` as in SQL. A box finds the features whose own box touches it. There are no spatial conditions, such as `intersects`.

A layer plugin of yours can use the store without the rest, with `MemoryStore` of `@map-worker/features/store`:

```ts
import { MemoryStore } from "@map-worker/features/store";

const store = new MemoryStore([
  { name: "towns", fields: [{ name: "people", type: "integer" }], features },
]);
const [shapes] = await store.shapes("towns", [[4, 50, 6, 52]], signal);
```

`FeatureStore` is its interface. A store belongs to one plugin: others go through the core.
