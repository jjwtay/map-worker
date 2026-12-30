# @map-worker/shapefile

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows shapefiles. It reads them in the web worker with [shapefile-ts](https://github.com/jjwtay/shapefile-ts) and draws them, so the page only gets images.

```sh
npm install @map-worker/core @map-worker/shapefile @map-worker/wms
```

[The demo](https://jjwtay.github.io/map-worker/demo/shapefile/) reads the coast and the roads of the world from GitHub in parts, and opens your own files. Its [source](https://github.com/jjwtay/map-worker/tree/main/packages/shapefile/examples/map) is in the repository, where `npm run demo:shapefile` starts it.

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/shapefile.ts
export { default } from "@map-worker/shapefile/plugin";
```

```ts
import { MapWorker } from "@map-worker/core";
import { shapefile } from "@map-worker/shapefile";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const roads = await worker.use(
  shapefile({
    url: "/shapefile.js",
    layers: [{ name: "roads", title: "Roads", data: "/roads.shp", style: { stroke: "#c00" } }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(roads);
```

**Each shapefile is one layer.** It knows no protocol, so XYZ and WMTS work as well. Layers can be drawn in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).

## Files

`data` is one of these:

- **The URL of a `.shp`.** The worker also loads the `.dbf`, `.prj` and `.cpg` beside it, and for [large files](#large-files) the `.shx` and `.qix`. Any of them can be missing.
- **The URL of a zip,** whatever its name is.
- **A `Blob` or `File`** with a zip, or with a `.shp` alone.
- **A list of files,** as from `<input type="file" multiple>`.

When a zip or a list has several shapefiles, `path` says which one it is, such as `"data/roads"`. Without it, the layer fails with a message that lists them.

**Text can be in many encodings,** and the `.cpg` or the table says which one. When neither does, Cyrillic and Greek are recognized in the first 64 kB of the table, and all else is UTF-8 or Windows-1252. Where that is wrong, `encoding` of a layer says what it is, such as `"windows-1250"`.

More layers can come and go later:

```ts
await roads.request({ type: "load", layers: [{ name: "mine", data: [...input.files] }] });
await roads.request({ type: "remove", layer: "mine" });
```

A URL in `load` has to be a complete one, such as `new URL("/roads.shp", location.href).href`. In `layers` of `shapefile()` it can be relative to the page.

## How far a layer is

The plugin does not wait for the files, and the map is drawn again once they are there. Events tell how it goes, and the request `status` gives the same at any time:

```ts
roads.on("message", ({ layer, status }) => {
  if (status.type === "loaded") {
    zoomTo(status.bbox);
  } else if (status.type === "failed") {
    show(`${layer}: ${status.message}`);
  }
});
```

- **`loading`** has the `bytes` so far, and the `total` when the server says it.
- **`loaded`** has the number of `features`, which are the shapes, the `bbox` in degrees, how many `problems` the files had, how many bytes were `read` so far, and `warnings` for people. A shape that cannot be read is left out, and so is one whose row in the table is deleted.
- **`failed`** has a message for people.

## Where the shapes are

- **Degrees are drawn as they are.** A file without a `.prj` has to be in degrees.
- **Web mercator** is converted.
- **Other systems,** such as UTM and state plane, need `projections`. Without them, the layer fails with the name of the system, and is never drawn in the wrong place.
- **An old datum,** such as NAD27, is drawn as if it were WGS 84. That can be 100 meters or more beside the right place, so the status has a warning. The `projections` are asked for these as well.

`projections` is the URL of a module of yours, which the worker imports. It gets the text of the `.prj`, and gives the projection. `@mapez/mapi-proj4` has all that [proj4](https://github.com/proj4js/proj4js) knows:

```ts
// src/projections.ts
import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/shapefile";

// The systems that maps can have, beside web mercator and degrees. Files can have any.
export const crs = ["EPSG:5041", "EPSG:5042"];

const projections: Projections = (definition) => new Proj4Projection(definition);

export default projections;
```

```ts
shapefile({ url: "/shapefile.js", projections: "/projections.js" });
```

- **`crs` is for the maps,** and not for the files. [The guide](https://jjwtay.github.io/map-worker/guide/projections) has more about it. It can be left out.
- **It has to be a file of its own,** built as the plugin is, with `@mapez/mapi-proj4` in it.
- **When it gives `undefined`,** it is as if there were none for that file.
- **For formulas of your own,** give a `MapProjection`: the functions `project` and `unproject`.
- **A position that the projection does not have** is left out, and the status has a warning.
- **Shapes can cross 180 degrees or have a pole inside,** as in files for Alaska and Antarctica. They are drawn on both sides of the map, without an outline where the file only cut them.
- **Lines are straight in degrees,** between the positions of the file. In the system of the file they can be a bit beside that, which can be seen for very long ones.
- **How exact an old datum is** depends on your projections. `proj4` needs a grid for some of them, such as NAD27.

## Rules and legend

`rules` draw shapes in another style, or only some of them, by the fields of the table and the scale of the map. They are [those of `@map-worker/features`](https://jjwtay.github.io/map-worker/packages/features#rules):

```ts
{
  name: "roads",
  data: "/roads.shp",
  rules: [
    {
      title: "Highways",
      filter: { op: "=", field: "type", value: "Major Highway" },
      style: { stroke: "#c00", strokeWidth: 3 },
    },
    { title: "Other roads", maxScaleDenominator: 5_000_000 },
  ],
}
```

- **The first rule that fits is used,** and a shape that none fits is not drawn, nor found by a click.
- **A filter needs the table,** which is read once for each shape that is in an image. From near, that is little. From far away it is nearly all of the table: for the roads of Natural Earth, whose table has 42 MB, the first map of most of the world took 13 seconds in place of 5, on a network with 50 Mbit/s. So use a `maxScaleDenominator`, or `levels` with smaller files.
- **Nothing is read beyond the scales of all rules.**
- **Deleted records are not drawn** when a filter had to be looked at.
- **A filter cannot have a geometry,** such as `intersects`.
- **With `levels`,** each file needs the fields of all rules.
- **A mistake makes the layer fail,** with a message that says which rule it is. The fields are only known once the file is there.

**`styles` are other ways to draw the layer,** such as in other colors, [as for `@map-worker/features`](https://jjwtay.github.io/map-worker/packages/features#styles). A map asks for one by its name, and the file is not read again for that. The countries of Natural Earth have a number from 1 to 7 for this, in `MAPCOLOR7`, which hardly any two neighbors share:

```ts
{
  name: "countries",
  data: "/ne_50m_admin_0_countries.shp",
  styles: [
    {
      name: "soft",
      rules: ["#f7c8b4", "#fbe5a6", "#cbe2b0", "#b3dcd8", "#c0cdec", "#dfc5e6", "#f3b9c9"].map(
        (fill, index) => ({
          filter: { op: "=", field: "MAPCOLOR7", value: index + 1 },
          style: { fill },
        }),
      ),
    },
  ],
}
```

The request `styles` replaces them while the layer is on the map, [as for `@map-worker/features`](https://jjwtay.github.io/map-worker/packages/features#styles). The shapes are not read again, only the table for new rules:

```ts
await shapes.request({ type: "styles", layer: "countries", styles: [{ name: "mine", rules }] });
```

It waits for a file that is still loading. A file of `levels` that no map needed yet is not loaded for it, so a rule that does not fit that one makes the layer fail later.

`getLegendGraphic` of [WMS](https://jjwtay.github.io/map-worker/packages/wms#legends) gives an entry for each rule with its `title`, or one with the title of the layer. The symbol is a circle, a line or a box, as the file has points, lines or polygons.

## Clicks

`getFeatureInfo` gives the records at a pixel as `application/geo+json`, the topmost first. The `id` is the number of the record in the file, from 1, and the `properties` are its attributes. Dates are text such as `2026-12-28`. An integer above 9,007,199,254,740,991 is rounded, since a number cannot hold it. The `geometry` is `null`.

## Queries with WFS

[`@map-worker/wfs`](https://jjwtay.github.io/map-worker/packages/wfs) reads the records too, with their geometries in degrees. They cannot be edited.

```ts
import { wfs } from "@map-worker/wfs";

const features = await worker.addProtocol(wfs());
await features.addLayers(roads);
const { features: near } = await features.getFeature({ typeName: "roads", bbox: [7, 46, 8, 47] });
```

- **The `id` is the number of the record,** as for clicks. It stays the same as long as the file does.
- **The fields are those of the table:** `string`, `integer` for numbers without decimals, `number`, `boolean`, `date` and `dateTime`. They are known once the status is `loaded`.
- **Records are found by `bbox` and by `ids`.** A `bbox` finds those whose own box touches it.
- **Records are found by their fields too,** with a [`filter`](https://jjwtay.github.io/map-worker/packages/wfs#filters) such as `{ op: "=", field: "type", value: "Ferry Route" }`. It can have all conditions but those with a geometry, such as `intersects`.
- **A `filter` has to read the table,** as a shapefile has no index for it, but only until the page is full. A `bbox` beside it makes that much less. For the roads of Natural Earth, whose table has 42 MB, the first 100 with a common value took 0.1 seconds on a network with 50 Mbit/s, and the few with a rare one took 9, since that needs the whole table. The next page goes on from there, and the same `filter` does not read again what it has read, as long as it is one of the latest eight.
- **Pages are in the order of the file.** Without a `bbox`, only the records of the page are read, and those before it if they were not read yet.
- **`sortBy` and a count read the whole table,** since only that has the values, and says which records are deleted. For a large file on a server, this can take many seconds. What a count has read of a table is not needed for the next one.
- **With `levels`,** WFS has the first file. It is loaded when it is asked for, and a question waits for it.
- **A shape that crosses 180 degrees** in a file of another system has positions on both sides, one after the other. It is not cut there, as it is for the map.

## Files from other sites

Many servers do not let a page of another site read their files. `proxy` is the address of a proxy of yours, with `{url}` where the link goes. Your own website is loaded without it:

```ts
shapefile({ url: "/shapefile.js", proxy: "https://example.com/proxy?url={url}" });
```

For anything else, such as a login, `fetcher` is the URL of a module of yours that downloads:

```ts
// src/fetcher.ts
import type { Fetcher } from "@map-worker/shapefile";

const fetcher: Fetcher = async (url, init) =>
  fetch(`/files?from=${encodeURIComponent(url)}`, { ...init, credentials: "include" });

export default fetcher;
```

It gets every link, also those of your own website. The `init` has the `headers` with the `Range` for a part of a large file, and the `cache` that makes parts fast. A proxy has to pass that on, or the file is loaded whole.

## Large files

A `.shp` on a server with more than 1 MB is read in parts: only the shapes that the map needs, once it needs them. Of the table, the start is loaded for its fields, and the rest when it is needed.

- **The server has to answer range requests,** as most servers for files do. Otherwise the file is loaded whole.
- **It needs the `.shx`,** which says where each record is. Without it, the file is loaded whole.
- **A `.qix` makes it much faster.** It says which shapes are where. Without it, or an `.sbn` of ArcGIS, the first image has to look at every shape, and the status has a warning. `ogrinfo` of [GDAL](https://gdal.org/) makes one: `ogrinfo roads.shp -sql "CREATE SPATIAL INDEX ON roads"`. So does [`writeQix`](https://github.com/jjwtay/shapefile-ts) of `@shapefile-ts/parser`, in Node.js.
- **Deleted records are drawn,** since only the table knows them. A click does not give them.
- **Shapes stay in memory,** up to 200 MB for all layers together, or as many bytes as `cacheBytes` of `shapefile()` says. Those that were not used for longest go first.
- **When the file changes on the server,** the layer is loaded again.

Files of the user with more than 50 MB are read in parts as well. What is loaded whole can have up to 250 MB for each shapefile, unpacked, or as many bytes as `maxBytes` says.

For a server that is far away, `requests` of a layer sets how the parts are asked for, such as `{ maxGap: 65_536, atOnce: 8 }`.

### Files for each scale

Far away, a map needs nearly all shapes of a file, but only little of each. So a large file needs coarser ones beside it, as a layer with `levels`:

```ts
shapefile({
  url: "/shapefile.js",
  layers: [
    {
      name: "shores",
      levels: [
        { data: "/GSHHS_f_L1.shp", maxScaleDenominator: 1_000_000 },
        { data: "/GSHHS_i_L1.shp", maxScaleDenominator: 20_000_000 },
        { data: "/GSHHS_c_L1.shp" },
      ],
    },
  ],
});
```

- **The nearest scale comes first,** and each level is used up to its `maxScaleDenominator`. When the last one has one too, the layer is empty beyond it, and nothing is read. That works with a single level as well.
- **Each file is opened when the map needs it.** Until then, a coarser one is drawn in its place.
- **Clicks only have an `id` on the first level,** since a shape has another number in each file.

### The shores of the world

The files above are those of [GSHHG](https://www.soest.hawaii.edu/pwessel/gshhg/), which is made from the World Vector Shoreline. Its server does not let other sites read them, so put them on yours:

1. Download the zip with the shapefiles, and unpack it. `GSHHS_shp` has a folder for each resolution: `f` for full, `h` for high, `i` for intermediate, `l` for low and `c` for crude.
2. Take the `.shp`, `.shx`, `.dbf` and `.prj` of the resolutions that you need. `L1` are the shores of the land without Antarctica, `L2` lakes, `L3` islands in them and `L4` ponds on those. `L5` and `L6` are Antarctica, with and without its shelf ice.
3. Make a `.qix` for each large one, as above, and put it beside the others.

GSHHG has the LGPL, so look at what that asks of you when you give the files to others.

`GSHHS_f_L1.shp` has 161 MB. On a network with 50 Mbit/s that takes 20 ms to answer, the first map of 1536 by 1024 pixels is there after:

| Map                          | Chromium | Firefox | WebKit |
| ---------------------------- | -------- | ------- | ------ |
| The full file, at zoom 10    | 6.0 s    | 7.0 s   | 6.4 s  |
| The world, from a small file | 0.2 s    | 0.2 s   | 0.5 s  |

The full file has Europe, Asia and Africa as one shape of 19 MB, which every map of a coast there needs. When the map is moved after that, it is there within 0.1 seconds if the shapes are in memory.
