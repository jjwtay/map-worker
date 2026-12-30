# Plan: shapefiles

Agreed on December 28, 2026, with the [decisions](#decisions) at the end. All of it is built. [PLAN.md](PLAN.md) has the design that this adds to, [WFSPLAN.md](WFSPLAN.md) that of features, and [KMLPLAN.md](KMLPLAN.md) that of KML, which has the same problems with loading.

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

`GSHHS_f_L1.shp` of GSHHG 2.3.7 has the shores of the world in full resolution: 179,837 polygons with 9.5 million positions, in 161 MB. This is what the first view of a map reads, in Node.js, with a `.qix` and without the `.dbf`. The time is that of a simulated network with 50 Mbit/s that takes 20 ms to answer, with 8 requests at once:

| Zoom | Shapes  | Positions | Of these needed | Read   | Requests | Time   |
| ---- | ------- | --------- | --------------- | ------ | -------- | ------ |
| 2    | 164,219 | 8,735,219 | 211,286         | 160 MB | 1,001    | 33.6 s |
| 6    | 27,083  | 1,694,056 | 92,997          | 68 MB  | 638      | 12.7 s |
| 8    | 2,164   | 1,205,145 | 33,708          | 30 MB  | 779      | 6.4 s  |
| 10   | 683     | 1,175,726 | 18,207          | 23 MB  | 466      | 4.9 s  |
| 14   | 3       | 1,161,109 | 264             | 19 MB  | 39       | 3.5 s  |

"Needed" leaves out positions that are less than half a pixel from the one before, and most of those outside of the map.

These numbers are with the changes to `shapefile-ts` that come [before it](#before-it). The first version of this table was too low: all of its views used one open file, which knew the boxes of the records already. The parser read small records twice in a first view, 39 MB with 1,520 requests at zoom 8. That was found and corrected on the way.

- **One polygon is 19 MB.** Europe, Asia and Africa are a single ring with 1,160,926 positions. A map of one fjord needs it, and there is no way to read a part of a record.
- **Far away, nearly all of the file is needed.** The crudest of the five resolutions has the whole world in a file of 0.16 MB, where the full one reads 160 MB.
- **The attributes can be larger than the shapes.** With the roads of Natural Earth, the first view at zoom 2 reads 55 MB with the `.dbf`, and 16 MB without it. Asking for no fields does not help: the parser reads the rows to see which are deleted.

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

Three changes to `shapefile-ts`, which are released with 0.7.0:

- **`records({ attributes: false })`** reads nothing of the `.dbf`. Deleted rows cannot be told apart then, so the plugin draws them. The guide says so.
- **The option `requests`** has `maxGap`, how far apart the parts of one request can be, and `atOnce`, how many requests there can be at the same time. The defaults are 16 kB and 4.
- **Small records are read once** in a first view, and not twice.

**What is right for a server** was tried with the shores on the simulated network. 8 requests at once are faster than 4 in each case. A gap of 64 kB in place of 16 is slower when the server takes 20 ms to answer, by 1.6 seconds at zoom 8, since it reads 47 MB and not 30. When it took 100 ms, the larger gap was the faster one. So the plugin uses 8 requests and 16 kB, and a layer can have other values.

## The layers

| Option of a layer | What it is                                                                           |
| ----------------- | ------------------------------------------------------------------------------------ |
| `name`, `title`   | As for `features`                                                                    |
| `data`            | The URL of a `.shp` or a zip, a `Blob` of a zip, or a list of files as from an input |
| `levels`          | In place of `data`: several files for one layer, each up to a scale                  |
| `style`, `rules`  | As for `features`, with the same types                                               |
| `path`            | Which shapefile it is, when a zip or a list has several                              |
| `encoding`        | For a table whose encoding is not known                                              |
| `requests`        | `maxGap` and `atOnce` of the parser, for a server that is far away                   |

- **One layer has one shapefile.** A zip or a list with several needs the `path` of one, which is an option of the layer. The error lists those that are there.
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

1. **The release of `shapefile-ts`,** with what is needed [before it](#before-it). Done, with 0.7.0.
2. **Whole files:** the package with `data` as a URL, `Blob` or zip, drawing with pieces, clicks, and degrees and web mercator. Built. [Below](#whole-files) is what came of it.
3. **Parts:** ranges, the cache by bytes, and `levels`. The trial is repeated in browsers, with a network of 20 ms and 50 Mbit/s. Built, with version 0.8.0 of `shapefile-ts`. [Below](#parts) is what came of it.
4. **Other coordinate systems,** with the module of the application. Built. [Below](#other-coordinate-systems) is what came of it.
5. **WFS:** boxes, ids and pages. The names and types of the fields are hard to change later, so it is before the release. Built. [Below](#wfs-as-built) is what came of it.
6. **The demo, the documentation and the first release.** Released with 0.13.0. [Below](#demo-as-built) is what came of it.
7. **Conditions on attributes** for WFS. Built. [Below](#conditions-as-built) is what came of it.

`rules` and the legend are a change of their own, before the release. Built. [Below](#rules-as-built) is what came of it.

Before the release, on that network and with a `.qix`:

- The shores in full resolution are there after 6 seconds at zoom 10. Reading them takes 4.9.
- Moving the map to where the shapes are in memory takes less than 0.1 seconds.
- With `levels`, the whole world is there within 1 second.

### Whole files

`GSHHS_f_L1.shp` from a fast server, through the whole plugin, with images of 256 by 256 pixels in web mercator:

|         | Chromium | Firefox | WebKit |
| ------- | -------- | ------- | ------ |
| Loading | 2.2 s    | 5.6 s   | 4.1 s  |
| Zoom 2  | 40 ms    | 41 ms   | 184 ms |
| Zoom 6  | 22 ms    | 23 ms   | 75 ms  |
| Zoom 10 | 12 ms    | 12 ms   | 40 ms  |
| Zoom 14 | 11 ms    | 11 ms   | 44 ms  |

- **Shapes on the same pixel** that are smaller than half of it become one dot. There are 164,219 shapes in the view at zoom 2.
- **Deleted rows are left out,** since the table is there anyway.
- **A server with a page for each address** that it does not know, as many applications have, does not make a `.prj` of it.
- **Longitudes from another meridian** than Greenwich are refused, as other systems are.

### Parts

On that network, with a map of 24 images of 256 by 256 pixels, and with a `.qix`:

|                                      | Chromium | Firefox | WebKit |
| ------------------------------------ | -------- | ------- | ------ |
| Full shores at zoom 10, from opening | 6.0 s    | 7.0 s   | 6.4 s  |
| Moved by one image, in memory        | 28 ms    | 34 ms   | 71 ms  |
| The world, with `levels`             | 0.2 s    | 0.2 s   | 0.5 s  |

So the goal of 6 seconds is reached in Chromium and just missed in the others. 26 MB have to be read, which alone takes 4.2 seconds.

- **`records({ without })`** is new in `shapefile-ts`. Without it, each move of the map would read the polygon with Europe again.
- **Parts are not kept in the cache of the browser.** Chromium asks for only one part of an address at a time when they are, and took 13.5 seconds.
- **Images share what they read:** those that wait at the same time are read for together, and nothing is read twice.
- **Browsers have 6 connections for a server with HTTP/1.1,** so 8 requests at once need HTTP/2. A larger gap than 16 kB did not help either.
- **Small files are loaded whole:** a `.shp` up to 1 MB from a server, and files of the user up to 50 MB. So is a file without a `.shx`, since all of it would be read to find the first shape.
- **A file is the same as long as its `Last-Modified` is,** and the `ETag` only counts without that. Servers that share their work can have different tags for one file, and other sites do not see it.

### Other coordinate systems

The option was `projector`, with the functions of `proj4`. Since version 0.18.0 it is `projections`, with those of `@mapez/mapi-proj4`, for all layer plugins alike. It was tried with `proj4` 2.23.1 and files of Natural Earth, which were converted before: roads in Albers for North America, provinces in UTM, and Antarctica in polar stereographic. The same shapes were found as in degrees, and Antarctica was the same at 900 places.

- **The box of an image is converted with positions all over it,** not only along its edges, and is made 1% larger for the curves between them.
- **Only the part where the file is** gets converted, since a projection such as UTM has no useful positions far away. When there are none even so, all shapes are looked at.
- **Shapes that cross 180 degrees** are drawn on both sides, and those around a pole are closed along the edge of the map. The plan had not thought of that, and without it there are lines through the whole map.
- **Positions that cannot be converted** are left out, with a warning in the status.

### WFS as built

- **The start of the table is loaded with the file,** at most 64 kB, since WFS asks for the fields at once. Before this step, the table waited for the first click.
- **Only the table says which records are deleted,** and pages have to leave those out. So what is known of each row stays in memory, and the next page does not read the rows before it again.
- **Shapes that the map has in memory** are used to find those in a box. Others are read only until the page is full.
- **With the roads of Natural Earth,** which have 56,600 records and a table of 42 MB, a page of 100 reads 0.1 MB, also one from the 50,000th record once they were counted. The first count reads the whole table, and so does each sorting.
- **Layers have their `bounds` now,** for all protocols.

### Rules as built

- **The code is that of `features`,** whose entry points `drawing` and `store` have it for other plugins now.
- **What is known of a record are a few bits:** whether it is deleted, and which filters it fits. So no row is read twice, whatever the scale, and images that wait at the same time share what they read.
- **From far away, a filter is slow on a server.** With 56,600 roads and a table of 42 MB, in Chromium on the network of the trial:

| Zoom | Without rules | With two filters |
| ---- | ------------- | ---------------- |
| 9    | 0.8 s         | 1.0 s            |
| 6    | 1.3 s         | 2.1 s            |
| 3    | 4.7 s         | 13.1 s           |

### Demo as built

- **GitHub answers range requests of other sites,** but does not let them see the length of a file, its `ETag` or when it was modified. So a change of a file would not be noticed, and the demo uses one version of Natural Earth.
- **There is no `.qix` on GitHub.** The demo has those of three files, compressed to 0.7 MB, and gives them through its `fetcher`.
- **The first map,** of northern Italy with all roads, reads 8 of 65 MB. The built demo had the files open after 0.5 to 1.2 seconds.
- **A `fetcher` gets the `cache`** as well now. Without it, Chromium would load one part at a time through each `fetcher`.

### Conditions as built

- **The conditions are those of `features`,** but for the spatial ones.
- **Which records meet the latest eight conditions** stays in memory, with a byte for each record. So a page goes on where the last one ended.
- **More rows are read at once the longer it takes,** from 16 up to 1024. With 256 at most and without growing, a rare value took 18 seconds in place of 9. Counts and sorting read as many now.

In Node.js, for the roads with 56,600 records, on the network of the trial:

|                                        | Time  | Read    |
| -------------------------------------- | ----- | ------- |
| The first 100 major highways, of 9,752 | 0.1 s | 0.2 MB  |
| The first 100 ferries, of 309          | 0.6 s | 2.6 MB  |
| The next 100                           | 0.8 s | 3.7 MB  |
| All 5 bypasses                         | 8.6 s | 41.9 MB |

## Decisions

Settled on December 28, 2026:

1. **The package is added,** with its three dependencies from `shapefile-ts`.
2. **Other coordinate systems come through a module of the application,** and `proj4` is not in the package. It is large, and many files are in degrees. The other side of it is that state plane and UTM files do not work without that module.
3. **`levels` is in the first version,** since shorelines need it.
4. **Clicks with `levels` have no `id`,** but for those on the first file. A record has another number in each file, so WFS would not know it, or would give another feature.
