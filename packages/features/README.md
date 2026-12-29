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

- **Coordinates are in degrees,** longitude first, as GeoJSON has them. Heights are left out. Layers can be drawn in `EPSG:3857` and `EPSG:4326`.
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

Features are kept in memory: without `persist`, they are gone when the worker ends. It finds them by id, by box, with comparisons, `like` and `isNull`, and combines these with `and`, `or` and `not`, with `null` as in SQL. A box finds the features whose own box touches it. It also has some [spatial conditions](#spatial-conditions).

A layer plugin of yours can use the store without the rest, with `MemoryStore` of `@map-worker/features/store`:

```ts
import { MemoryStore } from "@map-worker/features/store";

const store = new MemoryStore([
  { name: "towns", fields: [{ name: "people", type: "integer" }], features },
]);
const [shapes] = await store.shapes("towns", [[4, 50, 6, 52]], signal);
```

`FeatureStore` is its interface. A store belongs to one plugin: others go through the core.

When the fields are only known while the data is read, `addFields` adds more to a layer. They are `null` in the features that are there:

```ts
store.addFields("towns", [{ name: "river", type: "string" }]);
```

## Drawing

A layer plugin of yours can also draw shapes as this one does, with `@map-worker/features/drawing`. It gives each shape one of its looks, by the `rule` of the shape:

```ts
import {
  drawShapes,
  lookOf,
  projectionOf,
  reachOf,
  resolutionOf,
  toDegrees,
} from "@map-worker/features/drawing";

const LOOK = lookOf({ fill: "white", stroke: "black" });

async render(request: RenderRequest, signal: AbortSignal) {
  // A point beside the image can reach into it.
  const margin = reachOf(LOOK) * resolutionOf(request);
  const box = toDegrees(projectionOf(request.crs), request.bbox, margin);
  const [shapes = []] = await store.shapes("towns", [box], signal);
  return drawShapes(shapes, [LOOK], request, signal);
}
```

- **`shapesAt`** gives the ids of the shapes at a pixel. A click can be `CLICK_TOLERANCE` pixels off, so look for shapes with that much more margin.
- **`DRAWABLE_CRSS`** has the CRSs that it can draw in, for `crs` of your layers.
- **`LayerStyle`** has the rules of a layer: `at` gives the looks for a scale and the `filters` for the store, and `legend` what `legendEntries` draws. `checkRules` finds mistakes. For features that are not in a store, `propertyTest` of `@map-worker/features/store` tests a filter.
- **`walkWkb`** goes through a geometry, to draw something else there, such as an icon.

[`@map-worker/kml`](https://github.com/jjwtay/map-worker/tree/main/packages/kml) is such a plugin: it draws KML and KMZ files.

### Shapes with many positions

A track or a coast can have far more positions than an image has pixels. `visibleWkb` gives only what can be seen of a shape, which looks the same as all of it and is drawn far sooner. `prepareShape` makes a shape ready for that, once, when it is read:

```ts
import {
  drawShapes,
  lookOf,
  prepareShape,
  reachOf,
  SeenArea,
  SeenDots,
  visibleWkb,
} from "@map-worker/features/drawing";

const LOOK = lookOf({ stroke: "#dc2626", strokeWidth: 3 });

// Longitude and latitude, one after the other, and where each line begins.
const positions = Float64Array.of(8.5, 47.3, 8.6, 47.4, 8.8, 47.4);
const track = prepareShape("line", { positions, parts: Uint32Array.of(0) }, { canCrossSeam: true });

async render(request: RenderRequest, signal: AbortSignal) {
  const area = new SeenArea(request, request.bbox, reachOf(LOOK));
  const wkb = track && visibleWkb(track, area, { dots: new SeenDots(), rule: 0 });
  return drawShapes(wkb ? [{ id: "track", wkb, rule: 0 }] : [], [LOOK], request, signal);
}
```

- **`canCrossSeam`** is for shapes that can cross 180 degrees of longitude, such as a track over the Pacific. Without it, they get a line through the whole map there.
- **`SeenDots`** are the pixels that have a dot already, so that of many tiny shapes on one pixel only one is drawn. All shapes of an image share them. Leave them out for a click, which has to find each shape.

### Areas with a text

`areaPainter` draws areas and lines with dashes and a short text, such as those of warnings. No text covers another, and one is only drawn where its area has room for it. Each area is a report, whose `label` says where its text can go:

```ts
import { type AreaReport, areaPainter, labelPlace } from "@map-worker/features/drawing";

const report: AreaReport = {
  id: "flood-1",
  geometry,
  properties: { event: "Flood" },
  style: { color: "#1d4ed8", width: 2, dashes: [8, 4], fillOpacity: 0.2, text: "FLOOD" },
  label: labelPlace(geometry),
};
const painter = areaPainter();
painter.show([report]);
```

- **`show` needs all reports of the layer,** and not only those in an image: the texts are placed once for each scale, so that images beside each other fit.
- **`draw` and `idsAt`** take the reports that are in an image, or at a pixel. `ReportLayer` below gives them.
- **`areaSymbol`** draws the symbol of a style for a legend, and **`paintArea`** any shape with a style, without its text.

### Symbols at places

`symbolPainter` draws a symbol for each report, such as a station or a navaid. A symbol is plain data, so it can be drawn in a worker. Those of `@avwx-ts/symbols` and `@aixm-ts/symbols` have the same form:

```ts
import { type SymbolReport, symbolPainter } from "@map-worker/features/drawing";

const report: SymbolReport = {
  id: "ZRH",
  geometry: { type: "Point", coordinates: [8.5, 47.5] },
  properties: { name: "Zurich" },
  size: { width: 16, height: 16 },
  symbol: () => ({
    width: 16,
    height: 16,
    marks: [
      { type: "path", transform: [1, 0, 0, 1, 0, 0], data: "M8 1L15 15H1Z", fill: "#1d4ed8" },
    ],
  }),
  imageKey: "triangle",
  rank: 0,
  time: 0,
};
const painter = symbolPainter({ width: 40, height: 30 });
painter.show([report]);
```

- **The room is optional.** With it, a symbol that has less is not drawn, and `prefer` says which go first. Without it, all are drawn, also over each other.
- **`anchor`** is the pixel of the symbol that is at the place. Without it, the middle is.
- **Reports with the same `imageKey`** share one image, which is much faster than drawing each.
- **The higher `rank` is on top,** and of the same rank the later `time`.
- **`drawSymbol`** draws one symbol on a canvas, such as for a legend.

## Reports that come and go

`@map-worker/features/live` has what a layer plugin needs for data that is loaded again and again, and that is only true for a time:

```ts
import { Alarm, Feed, ReportLayer } from "@map-worker/features/live";

const layer = new ReportLayer<AreaReport>("warnings", [{ name: "event", type: "string" }]);
const alarm = new Alarm();

/** Draws again when others are shown, and waits for the next that begins or ends. */
const changed = (isChanged: boolean) => {
  if (isChanged) {
    painter.show(layer.reports);
    host.invalidate({ layer: "warnings" });
  }
  if (layer.nextChange !== undefined) {
    alarm.set(layer.nextChange, async () => changed(await layer.update(Date.now())));
  }
};

const feed = new Feed({
  everyMs: 5 * 60_000,
  load: async (signal) => changed(await layer.replace(await loadWarnings(signal), Date.now())),
  onFailed: (error, retryAt) => warn(error, retryAt),
});
feed.start();
```

- **`ReportLayer`** shows each report from its `startsAt` to its `endsAt`. Its `store` is for protocols, and `drawnIn` gives what is in a box, for a painter.
- **`Feed`** loads again after `everyMs`. After a failure it tries again after 1 minute, then 2 and so on, but never later than usual. It loads at most once a minute, and gives up after a minute, or after `limitMs`.
- **`Alarm`** does something at a time of the clock, also when the computer slept in between.

[`@map-worker/avwx`](https://github.com/jjwtay/map-worker/tree/main/packages/avwx) works like this.
