# Plan: shapefiles

Agreed on December 28, 2026, with the [decisions](#decisions) at the end. Nothing of it is built yet. [PLAN.md](PLAN.md) has the design that this adds to, [WFSPLAN.md](WFSPLAN.md) that of features, and [KMLPLAN.md](KMLPLAN.md) that of KML, which has the same problems with loading.

## Goal

`@map-worker/shapefile`: a layer plugin that draws shapefiles in the worker, and reads only the parts of them that the map needs. WMS, XYZ and WMTS show them, and WFS reads their records.

```ts
const shores = await worker.use(
  shapefile({
    url: "/shapefile.js",
    layers: [{ name: "shores", data: "/GSHHS_f_L1.shp", style: { fill: "#dfe7d5" } }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(shores);
```

- **It is a layer plugin like `features`.** It has the data and knows no protocol, so the core and the server plugins are not changed.
- **It is a package of its own,** since it needs a parser that nobody should get with GeoJSON. `AGENTS.md` limits the packages to agreed ones, so the change that adds it updates that rule.
- **Small shapefiles work without it:** `@shapefile-ts/geojson` turns them into `data` for `features`, which can also edit them. This package is for large ones, and for those that are to be shown without any code for them.

The first use is the World Vector Shoreline. GSHHG, a set of shapefiles in five resolutions, is made from it.

## The trial

On December 28, 2026, with `@shapefile-ts/parser` 0.6.0. The map has 1500 by 900 pixels, with Norway in the middle.

### How much is read

`GSHHS_f_L1.shp` of GSHHG 2.3.7 has the shores of the world in full resolution: 179,837 polygons with 9.5 million positions, in 161 MB. It was read in parts from a disk in Node.js, with a `.qix` and without the `.dbf`:

| Zoom | Shapes  | Positions | Of these needed | Read   | Requests | Time     |
| ---- | ------- | --------- | --------------- | ------ | -------- | -------- |
| 2    | 164,219 | 8,735,219 | 211,286         | 157 MB | 441      | 1,016 ms |
| 6    | 27,083  | 1,694,056 | 92,997          | 67 MB  | 582      | 222 ms   |
| 8    | 2,164   | 1,205,145 | 33,708          | 28 MB  | 733      | 111 ms   |
| 10   | 683     | 1,175,726 | 18,207          | 22 MB  | 390      | 85 ms    |
| 14   | 3       | 1,161,109 | 264             | 19 MB  | 6        | 68 ms    |

"Needed" leaves out positions that are less than half a pixel from the one before, and most of those outside of the map. The time has no network in it.

- **One polygon is 19 MB.** Europe, Asia and Africa are a single ring with 1,160,926 positions. A map of one fjord needs it, and there is no way to read a part of a record.
- **Far away, nearly all of the file is needed.** The crudest of the five resolutions has the same view in 0.16 MB, where the full one needs 157.
- **The attributes can be larger than the shapes.** With the roads of Natural Earth, the view at zoom 2 reads 67 MB with the `.dbf`, and 14 MB without it. Asking for no fields does not help: the parser reads the rows to see which are deleted.

### How long it takes to draw

An image of 256 by 256 pixels, on a canvas in the browsers of Playwright 1.66, with `ne_10m_land` of Natural Earth. It has 446,170 positions in 11 shapes. It is the median of 3 rounds:

| Zoom | Positions | Chromium | Firefox | WebKit |
| ---- | --------- | -------- | ------- | ------ |
| 2    | All       | 165 ms   | 204 ms  | 110 ms |
| 2    | Needed    | 48 ms    | 26 ms   | 21 ms  |
| 10   | All       | 86 ms    | 116 ms  | 94 ms  |
| 10   | Needed    | 18 ms    | 24 ms   | 18 ms  |

- **Most of the time goes into the canvas,** so positions that nobody can see have to be left out before it.
- **Looking at every position is not free either.** So a large shape is cut into pieces of 128 positions, each with its box. One that is outside of the image, or smaller than half a pixel, becomes its first and last position. For the polygon with Europe, an image at zoom 14 then has 18,392 positions and not 1,160,900. Choosing them takes 0.2 ms and not 2.6. Making the pieces takes about 40 ms, once.

### Reading from other sites

`fetch` with one `Range` works from another site in all three browsers, also when the server refuses the question that browsers ask before other headers. It was tried with files of Natural Earth on GitHub: a range that reaches past the end gives what there is, and one after the end gives the status 416.

| Where                       | Ranges       | From other sites |
| --------------------------- | ------------ | ---------------- |
| Natural Earth, on GitHub    | Yes          | Yes              |
| US Census Bureau            | Yes, of zips | No               |
| GSHHG, University of Hawaii | Yes, of zips | No               |

So most files come through a proxy, or are on the server of the application. NOAA refused the page of the World Vector Shoreline itself, so its own files were not looked at.

## Before it

Two small changes to `shapefile-ts`, in one release:

- **`records` without attributes,** which reads nothing of the `.dbf`. Until then the plugin can open the file twice, once without the table, but deleted rows are then drawn.
- **Requests for a slow network.** 733 requests for one view are too many. The parser joins what is less than 16 kB apart, and makes 4 requests at once. Both should be options, since a disk and a server need other values. The right ones for a server are to be measured.

## The layers

| Option of a layer | What it is                                                                           |
| ----------------- | ------------------------------------------------------------------------------------ |
| `name`, `title`   | As for `features`                                                                    |
| `data`            | The URL of a `.shp` or a zip, a `Blob` of a zip, or a list of files as from an input |
| `levels`          | In place of `data`: several files for one layer, each up to a scale                  |
| `style`, `rules`  | As for `features`, with the same types                                               |
| `encoding`        | For a table whose encoding is not known                                              |

- **One layer has one shapefile.** A zip with several needs the name of one: `{ url, path }`. The error lists those that are there.
- **The other files are found by their names:** `.shx`, `.dbf`, `.cpg`, `.prj` and `.qix` beside the `.shp`. Any of them can be missing, but without a `.prj` the positions have to be in degrees.
- **More can come later,** with the requests `load` and `remove` and the event `status`, as for KML.

### Levels

Files in several resolutions become one layer, which draws the one that fits the scale:

```ts
levels: [
  { data: "/GSHHS_f_L1.shp", maxScaleDenominator: 1_000_000 },
  { data: "/GSHHS_i_L1.shp", maxScaleDenominator: 20_000_000 },
  { data: "/GSHHS_c_L1.shp" },
];
```

It is in the first version, since the trial shows that a large file cannot be drawn from far away without it. The plugin makes no coarser files on its own. Without `levels`, a layer can have a scale limit, and then nothing is read beyond it.

## Loading

There is one way through the code. `openShapefile` reads parts of bytes, of a `Blob` or of a server, so only the source differs:

- **A server with ranges:** only the parts.
- **A server without them,** which answers with the whole file: that is kept, up to `maxBytes`.
- **A `Blob` or `File`:** parts, without loading the file.
- **A zip:** loaded and unpacked whole, up to `maxBytes`. It cannot be read in parts.
- **`proxy` and `fetcher`** are those of the KML plugin. The `fetcher` has to pass on the `Range`, so its type gets the headers. The code for both is copied from `kml` at first, as `avwx` does it with its own.
- **A server that changes a file while it is read** would give parts that do not fit. The plugin compares the `ETag` or the size with the first answer, and opens the file again when they differ.
- **Without an index,** the first image needs the box of every record, which is a walk through the file. That is fine for a `Blob`. For a server, the event `status` says that a `.qix` would help, and the documentation says how to make one.

## Drawing

1. The index gives the records whose boxes are in the image, with room for lines and points.
2. Shapes that are in memory are used, and the others are read. **A cache has them by record,** up to `cacheBytes`, and drops what was used longest ago. One shape can be larger than all of the others together, so it counts bytes and not shapes. Images that wait for the same record share one request.
3. A shape whose box is less than half a pixel is one point, or nothing.
4. The pieces leave out what cannot be seen. The result is small WKB in degrees, for this image only.
5. `drawShapes` of `@map-worker/features/drawing` draws it, and `shapesAt` finds what is at a pixel.

- **`features` is not changed for this,** and has the same styles. Leaving out positions would make it faster as well, but that is a change of its own.
- **Holes:** all rings of a record are drawn together with the rule "evenodd", so nobody has to find out which hole is in which ring. Two polygons of one record that lie on each other would have a hole there. The geometries for WFS come from `polygonsOf`, which is exact.
- **Rules with a filter** need attributes, so they read the fields that they name for the shapes of the image. The documentation says that this costs time on a server.
- **`minScaleDenominator` and `maxScaleDenominator`** of rules apply before anything is read.

## Coordinate systems

The images are in `EPSG:3857` and `EPSG:4326`, as for `features`. The files are often in others:

- **Degrees** are drawn as they are. Those of NAD83 and ETRS89 are taken for WGS 84, which is a difference of a meter or two. The older NAD27 can be more than 100 meters away, so the `status` says it.
- **Web mercator** is converted by the plugin, since that is one formula.
- **All others** need a function of the application, as a module that the worker imports, like the `fetcher`:

```ts
// src/projector.ts
import proj4 from "proj4";

export default (prj: string) => proj4(prj, "EPSG:4326"); // forward and inverse
```

Without it such a layer fails, with a message that names the system. It is never drawn in the wrong place. The box of an image is turned into that of the file with points along its edges, since a straight edge is a curve there.

## WFS

- **The id is the number of the record,** which stays the same as long as the file does.
- **The fields are those of the table:** text, `integer` for numbers without decimals, `number`, `date` and `boolean`. They are known from the header, without reading rows.
- **The first version finds** by box, by id, and in pages in the order of the file. Sorting reads the field of all rows.
- **Conditions on attributes** come after it. The code for them is in `features/src/internal`, so they need an entry point like `drawing`. Each has to read the table, as there is no index for it, and stops when the page is full.
- **With `levels`,** WFS has the first file, which is the one for the nearest scale.
- **Editing is not planned.** A shapefile cannot be changed in place.

## Dependencies

Agreed on December 28, 2026, as `AGENTS.md` asks for with runtime dependencies:

| Package                            | Version      | License | What it is for                                  |
| ---------------------------------- | ------------ | ------- | ----------------------------------------------- |
| `@shapefile-ts/parser`             | The next one | MIT     | Reads the files. It has no dependencies         |
| `@shapefile-ts/geojson`            | The same     | MIT     | Geometries for WFS                              |
| `@shapefile-ts/zip-adapter-fflate` | The same     | MIT     | Opens zips. It brings `fflate`, which `kml` has |

From this repository, it needs `@map-worker/core` as a peer dependency, and `@map-worker/features` for the drawing. `proj4` stays with the application.

## The demo

- **The coast and the roads of Natural Earth** from GitHub, which are in the public domain, with the bytes that were read so far. That shows best what this is for.
- **An own file,** by dropping a zip or the files of a set on the map.
- **GSHHG is not in it.** It has the LGPL, 149 MB as a zip, and a server that other sites cannot read from. The guide shows how to use it, with `levels`.

## Left out of the first version

- **Labels,** which `features` and `kml` do not have either.
- **Making coarser files or an index for a server.** `ogr2ogr` and `ogrinfo` do that, and `writeQix` of the parser too.
- **Heights and measures** (`Z` and `M`), and the triangles of multipatches in 3D. They are drawn flat.
- **Saving in the browser.** The server can say how long the parts may be kept.
- **Styles of other programs,** such as `.lyr` or `.sld` beside the file.

## Order

Each step is a change of its own, with tests first.

1. **The release of `shapefile-ts`,** with what is needed [before it](#before-it).
2. **Whole files:** the package with `data` as a URL, `Blob` or zip, drawing with pieces, clicks, and degrees and web mercator.
3. **Parts:** ranges, the cache by bytes, and `levels`. The trial is repeated in browsers, with a network of 20 ms and 50 Mbit/s.
4. **Other coordinate systems,** with the module of the application.
5. **WFS:** boxes, ids and pages. The names and types of the fields are hard to change later, so it is before the release.
6. **The demo, the documentation and the first release.**
7. **Conditions on attributes** for WFS.

Before the release, on that network and with a `.qix`:

- The shores in full resolution are there after 5 seconds at zoom 10, where 22 MB have to be read. That alone takes 3.5 seconds.
- Moving the map to where the shapes are in memory takes less than 0.1 seconds.
- With `levels`, the whole world is there within 1 second.

## Decisions

Settled on December 28, 2026:

1. **The package is added,** with its three dependencies from `shapefile-ts`.
2. **Other coordinate systems come through a module of the application,** and `proj4` is not in the package. It is large, and many files are in degrees. The other side of it is that state plane and UTM files do not work without that module.
3. **`levels` is in the first version,** since shorelines need it.
4. **Clicks with `levels` have no `id`,** but for those on the first file. A record has another number in each file, so WFS would not know it, or would give another feature.
