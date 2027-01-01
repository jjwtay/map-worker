# @map-worker/toolkit

What layer plugins for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) have in common, for plugins of your own: it draws shapes, labels and symbols, stores features, loads files, and loads data again. The plugins for [GeoJSON](https://github.com/jjwtay/map-worker/tree/main/packages/features), [KML](https://github.com/jjwtay/map-worker/tree/main/packages/kml), [shapefiles](https://github.com/jjwtay/map-worker/tree/main/packages/shapefile), [GPX](https://github.com/jjwtay/map-worker/tree/main/packages/gpx), [AIXM](https://github.com/jjwtay/map-worker/tree/main/packages/aixm), [weather](https://github.com/jjwtay/map-worker/tree/main/packages/avwx) and [alerts](https://github.com/jjwtay/map-worker/tree/main/packages/cap-alerts) are made with it.

```sh
npm install @map-worker/core @map-worker/toolkit
```

You do not need it for a map: it is no plugin itself. The page of the core says [how to make a layer plugin](https://jjwtay.github.io/map-worker/packages/core#a-layer-plugin).

| Import                        | What it has                                                                    |
| ----------------------------- | ------------------------------------------------------------------------------ |
| `@map-worker/toolkit/store`   | Stores for features, which find them by box and condition                      |
| `@map-worker/toolkit/drawing` | Drawing of shapes, areas with a text, symbols and legends                      |
| `@map-worker/toolkit/loading` | Downloads, also through a proxy, and what long loading needs                   |
| `@map-worker/toolkit/live`    | Data that is loaded again and again, and only true for a time                  |
| `@map-worker/toolkit`         | The types that a page needs too, such as `FeatureStyle` and `Fetcher`. No code |

## Layers

What each layer plugin needs, whatever it draws:

```ts
import { mapLayer, NamedLayers } from "@map-worker/toolkit/drawing";
import { fieldsOf, readableFeatures } from "@map-worker/toolkit/store";

const FIELDS = fieldsOf({ name: "string", people: "integer" });

const layers = new NamedLayers(options.layers.map((source) => new TownLayer(source, FIELDS)));

const plugin = {
  layers: () => Array.from(layers, ({ name, title }) => mapLayer({ name, title })),
  render: async (request, signal) => layers.get(request.layer).render(request, signal),
  features: readableFeatures((name) => layers.get(name).store),
};
```

- **`NamedLayers`** finds layers by their names. A name that it does not know is the error `LayerNotDefined`, and one that is there already is `DuplicateLayer`, as the core has them. `addAll` adds a list, or none of it when that fails, also when another plugin has one of the names.
- **`mapLayer`** says that the layer can be drawn in `DRAWABLE_CRSS` and clicked. `crs` gives it [other systems](#other-coordinate-systems).
- **`readableFeatures`** gives protocols such as WFS the features of a store, which they cannot change.

## Stores

`MemoryStore` keeps features in memory. It finds them by id, by box, with comparisons, `like` and `isNull`, and combines these with `and`, `or` and `not`, with `null` as in SQL. A box finds the features whose own box touches it. It also has some [spatial conditions](https://jjwtay.github.io/map-worker/packages/features#spatial-conditions).

```ts
import { MemoryStore } from "@map-worker/toolkit/store";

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

### Saving

`SavedStore` is the same, and saves every edit in the browser (IndexedDB), under a name of yours. A layer is only loaded when nothing was saved of it:

```ts
import { deleteSavedStore, SavedStore } from "@map-worker/toolkit/store";

const store = await SavedStore.open("my-towns", [
  { name: "towns", load: async () => ({ fields, features: await loadTowns() }) },
]);
await store.edit([{ type: "delete", layer: "towns", id: "7" }]);
```

- **An edit is done once it is saved.** When that fails, such as without space, nothing has changed.
- **One at a time can have a name,** in all tabs. `close` gives it free, and so does the end of the worker.
- **`deleteSavedStore("my-towns")`** deletes what was saved, once nobody has it any more.

## Drawing

`drawShapes` draws the shapes of a store, or of your own. It gives each shape one of its looks, by the `rule` of the shape:

```ts
import {
  drawShapes,
  lookOf,
  projectionOf,
  reachOf,
  resolutionOf,
  toDegrees,
} from "@map-worker/toolkit/drawing";

const LOOK = lookOf({ fill: "white", stroke: "black" });

async render(request: RenderRequest, signal: AbortSignal) {
  // A point beside the image can reach into it.
  const margin = reachOf(LOOK) * resolutionOf(request);
  const box = toDegrees(projectionOf(request), request.bbox, margin);
  const [shapes = []] = await store.shapes("towns", [box], signal);
  return drawShapes(shapes, [LOOK], request, signal);
}
```

- **`shapesAt`** gives the ids of the shapes at a pixel. A click can be `CLICK_TOLERANCE` pixels off, so look for shapes with that much more margin.
- **`DRAWABLE_CRSS`** has the CRSs that it can draw in, for `crs` of your layers.
- **`LayerStyle`** has the rules of a layer: `at` gives the looks for a scale and the `filters` for the store, and `legend` what `legendEntries` draws. `checkRules` finds mistakes. For features that are not in a store, `propertyTest` of `@map-worker/toolkit/store` tests a filter.
- **`pixelBox`** gives the box of the pixel of a click, and `foundFeatures` of `@map-worker/toolkit/store` the answer to it: the features with these ids, as GeoJSON.
- **`walkWkb`** goes through a geometry, to draw something else there, such as an icon.

### Other coordinate systems

`DRAWABLE_CRSS` are web mercator and degrees. All that draws can do others too when the view has its `projection`. `projectionFrom` makes it from one of an application, such as those of `@mapez/mapi-proj4`, which has all that [proj4](https://github.com/proj4js/proj4js) knows:

```ts
import { Proj4Projection } from "@mapez/mapi-proj4";
import { drawShapes, lookOf, projectionFrom } from "@map-worker/toolkit/drawing";

// The north pole is in the middle.
const arctic = projectionFrom(new Proj4Projection("EPSG:5041"));

const view = { ...request, projection: arctic };
return drawShapes(shapes, [lookOf({ fill: "white" })], view, signal);
```

- **`projectionOf`** gives the projection of a view: its own, or the one that is built in. `toDegrees` and `fromDegrees` convert boxes with it, whose edges can be curves, so the new box is around all of the old one.
- **`pixelsOf`** gives the function from a longitude and latitude to the pixel of an image.
- **`importProjections`** of `@map-worker/toolkit/loading` loads the module of an application, of the type `Projections`.
- **`isRepeated`** of a projection says whether its map shows the world again and again, as web mercator does.
- **Lines are straight in degrees** between two positions, so one along a parallel follows it, and is a curve on a map of a pole. `drawShapes` and the painters do that by themselves. For what you draw yourself, **`partsAlong`** gives the function from a line to the pixels of its parts on the map, with more positions where it bends.
- **`northOf`** gives the function from a place to the direction in which north is there, in degrees and clockwise from up. It is 0 on maps such as web mercator.
- **Many maps end somewhere,** such as one of the earth from space. `edge` of a projection says where, at a meridian or a circle. `drawShapes` and the painters cut lines and areas there, without an outline along it. `partsAlong` does the same: it gives no part for a line beyond the edge, and several for one that comes back. With `{ isRing: true }`, the parts are rings that are led along the edge, for filling. `pixelsAlong` cuts nothing.
- **A place beyond a circle** has no pixel: `pixelsOf` gives `NaN` there, which a canvas ignores. So test it before you move a canvas there, or what you draw is in its upper left corner.

For a plugin, `MapSystems` does all of this with the option `projections`. It is the URL of [a module of the application](https://jjwtay.github.io/map-worker/guide/projections) that also lists the systems:

```ts
import { mapLayer, MapSystems } from "@map-worker/toolkit/drawing";

let systems = new MapSystems();

const plugin = {
  init: async () => {
    systems = await MapSystems.open(options.projections);
  },
  layers: () => [mapLayer({ name: "towns", title: "Towns", crs: systems.names })],
  render: async (request, signal) => drawTowns(systems.viewOf(request), signal),
};
```

- **`open`** fails with the name of a system that the module lists but does not know.
- **`viewOf`** gives a request together with its `projection`.

### Past 180 degrees

An image of web mercator from 170 to 190 degrees shows the world twice. `drawWorlds` draws each copy, and `idsInWorlds` finds what is at a click in any of them. Mostly there is only one, and then they cost nothing. `labelsInWorlds` does the same for [texts as data](#texts-as-data):

```ts
import { drawWorlds, idsInWorlds } from "@map-worker/toolkit/drawing";

render: async (request, signal) =>
  drawWorlds(systems.viewOf(request), async (view) => drawTowns(view, signal)),
featureInfo: async (request, signal) => {
  const view = systems.viewOf(request);
  const ids = await idsInWorlds(view, request.featureCount, async (world) => townsAt(world, signal));
  return foundFeatures(store, "towns", ids);
},
```

- **`view.world.isFirst`** is for what is in both copies, such as a line over 180 degrees. Only the first one that asks for it gets `true`, and draws it. `visibleShape` does that by itself for shapes with `canCrossSeam`.
- **`OutdatedAreas`** gives the `areas` for `invalidate` when something has changed, in each system and all copies of the world that were drawn. Call `drawn` with each request and its projection, as `viewOf` gives it, and `of` with the box of the change and how far it reaches in pixels: `host.invalidate({ layer, ...areas.of(box, reach) })`.

### Shapes with many positions

A track or a coast can have far more positions than an image has pixels. `visibleShape` gives only what can be seen of a shape, which looks the same as all of it and is drawn far sooner. `prepareShape` makes a shape ready for that, once, when it is read:

```ts
import {
  drawShapes,
  lookOf,
  prepareShape,
  reachOf,
  SeenArea,
  SeenDots,
  visibleShape,
} from "@map-worker/toolkit/drawing";

const LOOK = lookOf({ stroke: "#dc2626", strokeWidth: 3 });

// Longitude and latitude, one after the other, and where each line begins.
const positions = Float64Array.of(8.5, 47.3, 8.6, 47.4, 8.8, 47.4);
const track = prepareShape("line", { positions, parts: Uint32Array.of(0) }, { canCrossSeam: true });

async render(request: RenderRequest, signal: AbortSignal) {
  const area = new SeenArea(request, request.bbox, reachOf(LOOK));
  const seen = track && visibleShape(track, area, { dots: new SeenDots(), rule: 0 });
  return drawShapes(seen ? [{ id: "track", rule: 0, ...seen }] : [], [LOOK], request, signal);
}
```

- **`canCrossSeam`** is for shapes that can cross 180 degrees of longitude, such as a track over the Pacific. Without it, they get a line through the whole map there.
- **An area that a file cut at 180 degrees** has no outline there, and none along a pole, also when `drawShapes` gets all of it.
- **`SeenDots`** are the pixels that have a dot already, so that of many tiny shapes on one pixel only one is drawn. All shapes of an image share them. Leave them out for a click, which has to find each shape.

### Areas with a text

`areaPainter` draws areas and lines with dashes and a short text, such as those of warnings. No text covers another, and one is only drawn where its area has room for it. Each area is a report, whose `label` says where its text can go:

```ts
import { type AreaReport, areaPainter, labelPlace } from "@map-worker/toolkit/drawing";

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
- **`labels`** gives the texts of an image [as data](#texts-as-data), and `draw` leaves them out when the request has `labels: false`.
- **`areaSymbol`** draws the symbol of a style for a legend, and **`paintArea`** any shape with a style, without its text.

### Symbols at places

`symbolPainter` draws a symbol for each report, such as a station or a navaid. A symbol is plain data, so it can be drawn in a worker. Those of `@avwx-ts/symbols` and `@aixm-ts/symbols` have the same form:

```ts
import { type SymbolReport, symbolPainter } from "@map-worker/toolkit/drawing";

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
- **A symbol that shows a direction,** such as that of the wind, has `hasDirection`. Then `symbol` is called with where north is at its place, to turn what has to turn. Texts can stay upright.
- **The higher `rank` is on top,** and of the same rank the later `time`.
- **`drawSymbol`** draws one symbol on a canvas, such as for a legend.

### Texts beside symbols

`areaPainter` places the texts of areas on its own. For texts of symbols, or of both together, there are the same three steps: collect all texts of the layer, find their places at a scale, and draw those of an image:

```ts
import {
  drawLabels,
  type LabelLayout,
  placeLabels,
  Scales,
  symbolLabel,
} from "@map-worker/toolkit/drawing";

const labels = towns.map(({ id, name, at }) =>
  // The symbol is 16 by 16 pixels, with its middle at the place.
  symbolLabel({ id, text: name, color: "#1f2937", at, box: [-8, -8, 8, 8] }),
);
const layouts = new Scales((scale): LabelLayout => ({
  labels,
  scale,
  spots: placeLabels(labels, scale),
}));

// After all else, so that the texts are on top.
drawLabels(context, labels, layouts.of(request).spots, request);
```

- **No text covers another one or a symbol.** It goes to the right of its symbol, to the left, above or below, or else it is left out.
- **`areaLabel`** makes the text of an area or a line, from its `style` and its `label`.
- **The one with the lower `order` goes first.** Without an order, the smaller area does, since it has fewer places.
- **`spots` of a text** are the places where it can go, the best first, in degrees and pixels beside that. You can give others.
- **Place all texts of the layer,** and not only those in an image, so that images beside each other fit. `Scales` keeps the places for each scale. Call its `clear` when the texts change.

### Texts as data

An application can [place the texts on its own](https://jjwtay.github.io/map-worker/packages/wms#texts-of-your-own). It then asks for images with `labels: false`, for which `drawLabels` draws nothing, and for the texts with the method `labels` of the plugin. `labelsIn` gives them, from the same places that are drawn:

```ts
import { labelsIn, labelsInWorlds } from "@map-worker/toolkit/drawing";

labels: async (request) =>
  labelsInWorlds(systems.viewOf(request), (view) => labelsIn(layouts.of(view), view)),
```

## Loading files

`Web` downloads files, also from websites that do not allow it from a page. An application gives you the address of a proxy, or the URL of a module of its own whose default export is a `Fetcher`:

```ts
import { openSource, Pace, Redraws, Web } from "@map-worker/toolkit/loading";

const web = await Web.open({ proxy: options.proxy, fetcher: options.fetcher });
const redraws = new Redraws((bbox) => host.invalidate({ layer, bbox, crs: "EPSG:3857" }));

const { chunks } = await openSource(file, web, { maxBytes: 250_000_000, signal });
const pace = new Pace(signal);
for await (const shape of parse(chunks)) {
  if (pace.isTired()) {
    await pace.rest();
  }
  redraws.add(await addToStore(shape));
}
redraws.now();
```

- **`Web`** has `get`, which fails unless the file is there, `bytes` for all of a small file, and `ask` for an answer with any status, such as to load a part of a file. Its errors have messages for people.
- **The website of the page is loaded without the proxy.** A `Fetcher` gets every link but those that begin with `data:` and `blob:`.
- **`openSource`** gives a file in chunks, and unpacks it when it is compressed with gzip. `bytesOf` puts chunks together.
- **`Redraws`** draws the map again at once for the first change, and then for all that came in the meantime. The time between two redraws doubles from a quarter of a second to a whole one, or to `longestPauseMs`.
- **`Pace`** lets messages through after each 12 milliseconds of work, so that it can be stopped, and images do not wait for it.
- **`AtOnce`** runs only so many downloads at the same time.

A plugin whose layers have files keeps them in `LayerFiles`, and says how far each is with a `FileStatus`:

```ts
import type { FileStatus } from "@map-worker/toolkit";
import { LayerFiles } from "@map-worker/toolkit/loading";

const files = new LayerFiles((source: TownFile) => new LoadedFile(source), layer.name);

for (const file of files.add(message.files)) {
  file.load();
}
files.remove(message.file).stop();
```

- **`add`** adds all files or none. It fails when there is one with the same `id`, or when the worker cannot load an address, since it does not know the page. `checkAddress` checks that alone.
- **`FileStatus`** is `loading`, `loaded` or `failed`, with the bytes, the features, the problems and the box, so that an application can show it for all plugins with the same code. `FileStatus<{ read: number }>` has more of its own when a file is loaded.
- **`TooLarge`** is the error for a file that has more than its `maxBytes`, which `openSource` throws.

## Reports that come and go

`@map-worker/toolkit/live` has what a layer needs for data that is loaded again and again, and that is only true for a time:

```ts
import { Alarm, Feed, ReportLayer } from "@map-worker/toolkit/live";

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

- **`drawReports` and `reportsAt`** draw a `ReportLayer` with its painter, and find what is at a pixel.
- **`ReportLayer`** shows each report from its `startsAt` to its `endsAt`. Its `store` is for protocols, and `drawnIn` gives what is in a box, for a painter.
- **`Feed`** loads again after `everyMs`. After a failure it tries again after 1 minute, then 2 and so on, but never later than usual. It loads at most once a minute, and gives up after a minute, or after `limitMs`.
- **`Alarm`** does something at a time of the clock, also when the computer slept in between.

`LiveLayers` holds all of these layers, and does what a plugin has to do with them. It is an object that the plugin uses, and not a class to extend:

```ts
import { MapSystems } from "@map-worker/toolkit/drawing";
import { LiveLayers, refreshTime } from "@map-worker/toolkit/live";

const everyMs = refreshTime(options.refreshMinutes ?? 5);
const layers = new LiveLayers(
  options.layers.map((source) => new WarningLayer(source, everyMs)),
  await MapSystems.open(options.projections),
);
layers.start();

const plugin = {
  infoFormats: ["application/geo+json"],
  layers: () => layers.list(),
  render: async (request, signal) => layers.render(request, signal),
  labels: async (request) => layers.labels(request),
  featureInfo: async (request, signal) => layers.featureInfo(request, signal),
  features: readableFeatures((name) => layers.get(name).store),
  dispose: () => layers.stop(),
};
```

- **The systems** that the layers can be drawn in are the second argument, and can be left out: see [other coordinate systems](#other-coordinate-systems).
- **What a layer needs for it** is in the type `LiveLayer`: `start`, `stop` and `refresh`, such as those of its `Feed`, and `render`, `idsAt` and its `store`. With texts, it also has `labels`, which its painter gives.
- **`refreshTime`** checks an option in minutes, which has to be 1 at the least.

[`@map-worker/avwx`](https://github.com/jjwtay/map-worker/tree/main/packages/avwx) and [`@map-worker/cap-alerts`](https://github.com/jjwtay/map-worker/tree/main/packages/cap-alerts) work like this.
