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
| `rules`  | Which features are drawn at which scale, and how: see [below](#rules)                          | All, with `style`      |

- **Coordinates are in degrees,** longitude first, as GeoJSON has them. Heights are left out.
- **Layers can be drawn** in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).
- **Features without an `id` get a number.** Two with the same `id` in a layer are an error, and so is a `GeometryCollection`.
- **Without `fields`,** a property whose values are of several types, or are objects or lists, becomes text.
- **What was added first is at the bottom.**

## Rules

With `rules`, a layer has other features or another style for some of them, by their properties and the scale of the map:

```ts
{
  name: "cities",
  data: "/cities.geojson",
  style: { fill: "#e76f51", stroke: "white" },
  rules: [
    {
      title: "More than 5 million",
      filter: { op: ">", field: "people", value: 5_000_000 },
      style: { pointRadius: 8 },
    },
    { title: "More than 1 million", filter: { op: ">", field: "people", value: 1_000_000 } },
    { title: "Others", maxScaleDenominator: 20_000_000 },
  ],
}
```

From far away, this draws the cities with more than a million people, and those with more than 5 million larger. From zoom 5 on, it draws all of them.

- **The first rule that fits is used.** One without a `filter` fits all features, so it is for the rest when it is the last.
- **A feature that no rule fits is not drawn,** and a click does not find it. WFS still gives it.
- **`filter` has the conditions of a query.** What is `null` meets no comparison.
- **`minScaleDenominator` is the nearest scale, and `maxScaleDenominator` where it ends,** as in WMS: `25_000` is 1:25,000, and a larger number is further away. A rule is used at the first, but not at the second.
- **`style` only needs what is different** from the `style` of the layer.
- **`title` is for the [legend](#legend).**
- **A mistake is an error when the plugin is added,** such as a field that is not there.

The scale is that of the equator, for a pixel of 0.28 mm, as OGC has it. In web mercator, with tiles of 256 pixels:

| Zoom | Scale         | Zoom | Scale       |
| ---- | ------------- | ---- | ----------- |
| 0    | 1:559,082,264 | 9    | 1:1,091,958 |
| 1    | 1:279,541,132 | 10   | 1:545,979   |
| 2    | 1:139,770,566 | 11   | 1:272,989   |
| 3    | 1:69,885,283  | 12   | 1:136,495   |
| 4    | 1:34,942,642  | 13   | 1:68,247    |
| 5    | 1:17,471,321  | 14   | 1:34,124    |
| 6    | 1:8,735,660   | 15   | 1:17,062    |
| 7    | 1:4,367,830   | 16   | 1:8,531     |
| 8    | 1:2,183,915   | 17   | 1:4,265     |

## Styles

A layer can have other ways to draw it, each with a name, such as for a choice of colors:

```ts
{
  name: "cities",
  data: "/cities.geojson",
  style: { fill: "#e76f51", stroke: "white" },
  styles: [
    { name: "dark", title: "Dark", style: { fill: "#264653" } },
    {
      name: "size",
      title: "By size",
      rules: [
        { title: "Large", filter: { op: ">", field: "people", value: 5_000_000 }, style: { fill: "#c00" } },
        { title: "Others" },
      ],
    },
  ],
}
```

```ts
const { image } = await client.getMap({ ...map, layers: ["cities"], styles: ["size"] });
```

- **The `style` and `rules` of the layer are its default style,** which has the name `""`.
- **What the `style` of one leaves out** is as in the `style` of the layer.
- **The `rules` of the layer are not used** in the others. One without its own draws all features.
- **Each has its own legend,** with `style` in `getLegendGraphic`, and a click finds what it draws.
- **The capabilities have them,** with their titles.

A request replaces the styles of a layer that is on the map, such as for people who choose their own colors:

```ts
await cities.request({
  type: "styles",
  layer: "cities",
  styles: [{ name: "mine", style: { fill: "#0a7" } }],
});
```

- **It has all styles of the layer.** One that is not in it is gone. The `style` and the `rules` of the layer stay.
- **Maps are drawn again,** and ask for the styles that they had. When one is gone, that fails with `StyleNotDefined`, so keep its name or change the `styles` of the map too.
- **With a mistake it is refused,** such as a rule about a field that is not there. The layer keeps the styles that it had.

[`@map-worker/sld`](https://jjwtay.github.io/map-worker/packages/sld) makes such styles from a file in SLD, as GeoServer and QGIS write them.

## Legend

[`getLegendGraphic`](https://jjwtay.github.io/map-worker/packages/wms#legends) of WMS gives the legend of a layer:

```ts
const { entries } = await client.getLegendGraphic({ layer: "cities", output: "entries" });
```

- **Each rule is an entry,** in their order, with its `title`. A rule without one has only its symbol. With a `scale`, there are only the rules for it.
- **A layer without `rules`** has one entry, with the title of the layer.
- **The symbol is a circle, a line or a box,** as the first feature is that fits the rule, or else the first one of the layer. Without any, it is a box. It is drawn as on the map, so a circle that is larger than the symbol is cut off: ask for a larger `width` and `height` then.
- **Rules with the same title and symbol are one entry,** such as one for near and one for far. One that draws nothing has none.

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

## Saving

With `persist`, the features are saved in the browser (IndexedDB), under a name of yours:

```ts
const map = await worker.use(
  features({ url: "/features.js", persist: "my-parcels", layers: [{ name: "parcels", data }] }),
);
```

- **`data` is only for the first time.** Later, a layer has what was saved, and its `data` is not loaded. A layer that is new gets its `data`.
- **An edit is done once it is saved.** When that fails, such as without space, nothing has changed.
- **One worker at a time can have a name,** so a second tab gets an error that says so. It needs a page with HTTPS, or on localhost.
- **All of it is in memory as well,** and read when the worker starts. With 100,000 small polygons, the first start takes 4 seconds in Chromium and 13 in Firefox, a later one 1 to 2, and an edit about 1 millisecond.
- **`fields` can change.** A field that is new is `null` in the features that were saved. One that is gone is left out.
- **It is no backup.** The browser can delete it when space runs out, and people can too. Ask it to keep it with `navigator.storage.persist()` on the page.

`deleteSavedFeatures("my-parcels")` deletes them, once no worker has them any more: remove the plugin first.

## Queries and edits

The plugin has the [`features`](https://jjwtay.github.io/map-worker/packages/core#features) of the core, so every protocol that asks for features can query and edit its layers. [`@map-worker/wfs`](https://jjwtay.github.io/map-worker/packages/wfs) does both. After an edit, the images of that area are outdated, and the page hears of it.

### Spatial conditions

A filter can have a geometry, as in GeoJSON, in degrees. It works in queries and in the `filter` of a [rule](#rules), also with `and`, `or` and `not`:

| Condition    | Finds features that                                                      |
| ------------ | ------------------------------------------------------------------------ |
| `intersects` | Have any point in common with the geometry, also when they only touch it |
| `disjoint`   | Have none                                                                |
| `within`     | Have no point outside of the geometry, and some inside of it             |
| `contains`   | Have no point of the geometry outside of them, and some inside           |
| `dwithin`    | Are at most so many `meters` from it, at any place                       |

```ts
const filter = {
  op: "dwithin",
  geometry: { type: "Point", coordinates: [5.1, 52.1] },
  meters: 500,
} as const;
```

- **The answers are those of PostGIS,** whose results the tests have. So a point on the edge of a polygon intersects it, but is not within it.
- **There is no tolerance.** Two edges are only the same when their positions are, or lie exactly on one line.
- **Meters are on a sphere,** which is up to about 0.5% off: 2.5 meters in 500. That is enough to find what is near, and not to measure land.
- **Lines between two positions are straight in degrees,** and not the shortest way over the earth.
- **A feature without a geometry** is not found, nor with `not`, as with `null` in SQL.
- **The antimeridian:** `dwithin` finds what is on the other side of it. For the others, split a geometry there, as GeoJSON says.
- **It takes milliseconds** when few features are near the geometry. With 100,000 small polygons, a circle that 12,700 of them touch took 40 to 50 ms, and an area with 50,000 positions 0.2 to 0.6 seconds.
- **A query that takes long can be stopped,** and lets other requests go on.

## The store

Features are kept in memory: without `persist`, they are gone when the worker ends. They are found by id, by box, with comparisons, `like` and `isNull`, combined with `and`, `or` and `not`, with `null` as in SQL. A box finds the features whose own box touches it.

The store, the drawing and the legends are in [`@map-worker/toolkit`](https://github.com/jjwtay/map-worker/tree/main/packages/toolkit), for layer plugins of your own.
