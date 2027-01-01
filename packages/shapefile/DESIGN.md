# Design of `@map-worker/shapefile`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it.

Small shapefiles work without it: `@shapefile-ts/geojson` turns them into data for `features`, which can also edit them. This package is for large ones, of which it reads only the parts that the map needs. The first use were shorelines, so most was measured with `GSHHS_f_L1.shp` of [GSHHG](https://www.soest.hawaii.edu/pwessel/gshhg/): 179,837 polygons with 9.5 million positions, in 161 MB. The network was a simulated one, with 50 Mbit/s and 20 ms for an answer.

## Reading in parts

What the first view of a map of 1500 by 900 pixels reads, with a `.qix`, in Node.js:

| Zoom | Shapes  | Positions | Of these needed | Read   | Requests | Time   |
| ---- | ------- | --------- | --------------- | ------ | -------- | ------ |
| 2    | 164,219 | 8,735,219 | 211,286         | 160 MB | 1,001    | 33.6 s |
| 6    | 27,083  | 1,694,056 | 92,997          | 68 MB  | 638      | 12.7 s |
| 10   | 683     | 1,175,726 | 18,207          | 23 MB  | 466      | 4.9 s  |
| 14   | 3       | 1,161,109 | 264             | 19 MB  | 39       | 3.5 s  |

- **Far away, nearly all of the file is needed.** So a layer can have `levels`: coarser files for other scales. The plugin does not make them.
- **One polygon has 19 MB:** Europe, Asia and Africa are a single ring. There is no way to read a part of a record.
- **8 requests at once, with gaps of up to 16 kB in one.** That was the fastest. With 64 kB it read 47 MB in place of 30 at zoom 8, and took 1.6 seconds longer. With a server that takes 100 ms to answer, 64 kB was faster, so a layer can have other values.
- **Parts are not kept in the cache of the browser.** Chromium asks for only one part of an address at a time when they are, and took 13.5 seconds in place of 6.
- **Shapes stay in memory by their bytes,** and not by their number, since one can be larger than all others together.
- **Images that wait at the same time share what they read.**
- **Small files are loaded whole,** and so is one without a `.shx`, since all of it would be read to find the first shape.
- **A file that changes while it is read** is noticed by its `Last-Modified`, and by the `ETag` only without that. Servers that share their work can have different tags for one file.
- **A zip is loaded whole.** It cannot be read in parts.

In browsers, with a map of 24 images:

|                                      | Chromium | Firefox | WebKit |
| ------------------------------------ | -------- | ------- | ------ |
| Full shores at zoom 10, from opening | 6.0 s    | 7.0 s   | 6.4 s  |
| Moved by one image, in memory        | 28 ms    | 34 ms   | 71 ms  |
| The world, with `levels`             | 0.2 s    | 0.2 s   | 0.5 s  |

26 MB have to be read for the first, which alone takes 4.2 seconds.

## Drawing

An image of 256 by 256 pixels of the full shores in memory, in milliseconds:

| Zoom | Chromium | Firefox | WebKit |
| ---- | -------- | ------- | ------ |
| 2    | 40       | 41      | 184    |
| 6    | 22       | 23      | 75     |
| 10   | 12       | 12      | 40     |
| 14   | 11       | 11      | 44     |

- **Only the positions that can be seen are drawn.** With 446,170 positions at zoom 2, that took 48 ms in Chromium in place of 165.
- **Shapes on the same pixel** that are smaller than half of it become one dot.
- **All rings of a record are drawn together** with the rule "evenodd", so nobody has to find out which hole is in which ring. WFS gives exact polygons.

## Coordinate systems

- **A file that cannot be converted fails,** with the name of its system. It is never drawn in the wrong place.
- **`projections` is a module of the application,** so that nobody gets proj4js without needing it.
- **The system of a file has no edge,** unlike that of a map. A file has its numbers, also where a map in the same system would show nothing.
- **Only the part where the file is gets converted,** since a projection such as UTM has no useful positions far away.
- **Shapes that cross 180 degrees are drawn on both sides,** and those around a pole are closed along the edge of the map. Without it there are lines through the whole map.

It was tried with files of Natural Earth that were converted before: roads in Albers, provinces in UTM, and Antarctica in polar stereographic.

## Rules, clicks and WFS

- **The `id` is the number of the record.** With `levels`, clicks only have one on the first file, since a record has another number in each.
- **What is known of a record are a few bits:** whether it is deleted, and which filters it fits. So no row is read twice.
- **Only the table says which records are deleted.** Drawing does not read it for that, so they are drawn when a file is read in parts.
- **A filter needs the table,** which can be larger than the shapes and has no index. For 56,600 roads with a table of 42 MB, in Chromium:

| Zoom | Without rules | With two filters |
| ---- | ------------- | ---------------- |
| 9    | 0.8 s         | 1.0 s            |
| 6    | 1.3 s         | 2.1 s            |
| 3    | 4.7 s         | 13.1 s           |

- **A query stops when its page is full,** and reads more rows at once the longer it takes, from 16 up to 1024. With the same roads, in Node.js:

| Query                                  | Time  | Read    |
| -------------------------------------- | ----- | ------- |
| The first 100 major highways, of 9,752 | 0.1 s | 0.2 MB  |
| The first 100 ferries, of 309          | 0.6 s | 2.6 MB  |
| All 5 bypasses                         | 8.6 s | 41.9 MB |

## The demo

It reads Natural Earth from GitHub, which answers requests for parts, but does not let other sites see when a file has changed. So it uses one version. GSHHG is not in it: it has the LGPL, and a server that other sites cannot read from.

## Left out

- **Labels,** which come [for all layers](https://github.com/jjwtay/map-worker/issues/87).
- **Editing.** A shapefile cannot be changed in place.
- **Making coarser files, or an index for a server.** GDAL does that, and `writeQix` of `shapefile-ts`.
- **Heights and measures,** and multipatches in 3D. They are drawn flat.
