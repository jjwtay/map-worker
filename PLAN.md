# Plan

What is ahead, and in which order. What is built is in the `README.md` of each package, and why it is so, with what was measured, in its `DESIGN.md`. That [of the core](packages/core/DESIGN.md) has the idea of the whole worker.

Smaller things are in [the issues](https://github.com/jjwtay/map-worker/issues).

## Version 0.18.0

Seven layer plugins were made in a short time, and nobody uses the packages yet. So what was there several times is put together, and what did not fit is changed. All of it is built: the package `@map-worker/toolkit`, one interface for projections, one way to place texts, and the same API in all layer plugins. `.changeset/` has the changes for applications.

What is left is the release. `@map-worker/toolkit` is new on npm.

## Then, in this order

### 1. All projections of proj4js

Every projection that proj4js has should work in every layer plugin, and not only `EPSG:3857` and `EPSG:4326`.

- **They come through `@mapez/mapi-proj4`,** and never from proj4js itself. An application gives them in a module, as [the `projections` of `shapefile`](packages/shapefile/README.md#where-the-shapes-are). The two that are there stay built in.
- **First `EPSG:3395` and the poles** with `EPSG:5041` and `EPSG:5042`, then the rest.
- **What crosses the antimeridian or goes around a pole** is up to a small package `@mapez/geometry`, which `avwx-ts` and `cap-alerts-ts` can use as well. Maps get the shapes that are not cut, and GeoJSON those that are.
- **What is there:** [the interface of the toolkit](packages/toolkit/DESIGN.md#projections), which is tested with all of them, and through which everything is drawn.

### 2. Labels

- **For applications that place them on their own:** `labels: false` leaves them out of an image, and `getLabels` gives them with their size, their priority and the places where they can go.
- **Then [labels in the styles](https://github.com/jjwtay/map-worker/issues/87)** of `features` and `shapefile`.

### 3. 3D globes

[Layers with heights](https://github.com/jjwtay/map-worker/issues/97), for the camera of `@map-worker/view`.

### 4. OGC API – Tiles and – Maps

[Server plugins](https://github.com/jjwtay/map-worker/issues/22) with `ogcapi-ts`, which has to be made first. OGC API – Features can come later, with the same methods of the core as WFS.

## On hold: stores for databases

[A store for SQLite with kenro](https://github.com/jjwtay/map-worker/issues/15), and after it one for PGlite with PostGIS. They are only needed for data that does not fit in memory, or for all that PostGIS has. So they wait until somebody asks for them.

- **Each is a package of its own,** `@map-worker/store-kenro` and `@map-worker/store-pglite`, so that nobody gets their download or their license without choosing it. The PostGIS package of PGlite also has the GPL.
- **They implement `FeatureStore`,** and pass the tests of the memory store. The code that writes SQL is shared.
- **`features` gets the option to choose a store** by the URL of its module, since a database cannot be sent to a worker.

| Store            | Download, compressed          | License                                      |
| ---------------- | ----------------------------- | -------------------------------------------- |
| SQLite and kenro | 1.3 MB, with SQLite           | MIT or Apache-2.0                            |
| PGlite, PostGIS  | 25 MB, of which PostGIS is 20 | Apache-2.0; the PostGIS package also has GPL |

Both were tried on December 27, 2026, in a worker in Chromium, with kenro 0.4.0 and PGlite 0.6.4. In milliseconds, with 100,000 polygons of 12 points. "Memory" was a simple index, for comparison:

|                                            | Memory    | kenro | PGlite |
| ------------------------------------------ | --------- | ----- | ------ |
| First start                                | 0         | 120   | 5,300  |
| Load all                                   | 77        | 2,050 | 3,430  |
| Features in a small box (about 300)        | 0.1       | 2.8   | 5.6    |
| `ST_Intersects` with a circle of 40 points | -         | 199   | 9      |
| `ST_DWithin`                               | -         | 7     | 1.3    |
| Screen with 27,780 shapes                  | 87        | 281   | 503    |
| One edit, not saved                        | under 0.1 | 0.1   | 0.2    |

- **The two gave the same counts,** also in Firefox and WebKit with 10,000 polygons, and both undid a failed transaction.
- **kenro saves in OPFS,** with 8 ms for an edit, and opens again in 0.12 seconds. It called itself unstable.
- **PGlite saves in IndexedDB after every query,** also one that only reads. A query then took 25 ms and not 1, so `features` would have to keep the shapes on the screen in memory.
- **`relaxedDurability` of PGlite loses data.** After a reload, the tables were gone.
- **PGlite in OPFS** was as fast as in memory, but its documentation says that Safari cannot do it. It needs about 2 seconds to open again.
- **Not tried:** real Safari, phones, large shapes, and distances in meters.

## Later, without a plan yet

- **A library that draws polygons,** for any map and also with heights, which the toolkit would use.
- **Real WFS requests with XML,** for WFS clients that exist.
