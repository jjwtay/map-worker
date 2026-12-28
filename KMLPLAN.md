# Plan: KML

A draft from a discussion on December 27, 2026. Nothing of it is built as a package yet, but the [demo](packages/features/examples/kml) has a plugin that works. [PLAN.md](PLAN.md) has the design that this adds to, and [WFSPLAN.md](WFSPLAN.md) that of features.

## Goal

`@map-worker/kml`: a layer plugin that reads KML and KMZ files in the worker and draws them as they are meant to look. WMS shows them, and WFS reads their placemarks.

```ts
const kml = await worker.addPlugin({ url: kmlUrl, options });

const maps = await worker.addProtocol(wms());
const features = await worker.addProtocol(wfs());
await maps.addLayers(kml);
await features.addLayers(kml);
```

- **It is a layer plugin like `features`.** It has the data and knows no protocol, so the core and the server plugins are not changed.
- **It is a package of its own,** since it needs a parser for KML, which nobody should get with GeoJSON. `AGENTS.md` limits the packages to agreed ones, so the change that adds it updates that rule.
- **Each file is one layer.** The folders in it are not layers: files can have thousands.

## What there is

The worker of the demo has about 2,300 lines, with tests in Node.js and in all three browsers.

| Part                                                              | In the package                 |
| ----------------------------------------------------------------- | ------------------------------ |
| Reading KML in pieces, and KMZ                                    | Yes                            |
| Styles: shared, linked, style maps, in other files of a KMZ       | Yes                            |
| Icons with scale, hot spot, heading and color                     | Yes                            |
| Ground overlays, turned, with four corners, over the antimeridian | Yes                            |
| What is at a pixel, and queries                                   | Yes, with [other fields](#wfs) |
| Showing and hiding nodes                                          | Yes                            |
| The function that loads from other sites                          | Yes, see [below](#loading)     |
| The rows of the tree, and which folders are open                  | No, the demo keeps it          |
| The address of a proxy, saving the original file                  | No, the demo keeps it          |

## Before it

### An entry point of `features`

The demo imported files of `packages/features/src/internal`, which a package cannot do.

**Done:** `@map-worker/features/drawing`, for layer plugins that draw shapes of their own. The demo uses it. It has only what KML needs:

- `drawShapes` and `shapesAt`: draw shapes with a list of looks, and find those at a pixel;
- `Look`, `lookOf` and `reachOf`: a complete style, and how far it reaches past a geometry;
- the projections, with the boxes in degrees and back;
- `walkWkb`, which the icons need for the points.

The features are in `MemoryStore` of `@map-worker/features/store`, which is public: [the trial](#the-trial-of-the-store) shows that it is enough, with `addFields`, which is new.

- **Not a copy of the code:** a mistake in the renderer would have to be corrected twice.
- **Not a package of its own yet:** `PLAN.md` has a universal library that draws polygons for later. It can replace this entry point, so its API stays small.

### A release of `kml-ts`

The demo has a build of `@kml-ts/parser` in `vendor/` that is newer than the published 0.10.1. The package needs `kmzStyleResolver` and the option `severalHoles` from it. A published package cannot depend on a file, so that release comes first.

## Dependencies

Agreed on December 27, 2026, as `AGENTS.md` asks for with runtime dependencies:

| Package                      | Version         | License | What it is for                                  |
| ---------------------------- | --------------- | ------- | ----------------------------------------------- |
| `@kml-ts/parser`             | After 0.10.1    | MIT     | Reads KML in pieces, and finds the styles       |
| `@kml-ts/geojson`            | 0.10.1 or later | MIT     | Turns placemarks into GeoJSON                   |
| `@kml-ts/zip-adapter-fflate` | 0.10.1 or later | MIT     | Opens KMZ files                                 |
| `@xmlez/adapter-sax`         | 0.18.0 or later | MIT     | Reads XML in a worker, which has no `DOMParser` |

They bring these with them:

| Package            | Version   | License       | Needed by                                          |
| ------------------ | --------- | ------------- | -------------------------------------------------- |
| `@kml-ts/kml22-gx` | 0.10.1    | MIT           | `@kml-ts/parser`                                   |
| `@kml-ts/kml23`    | 0.10.1    | MIT           | `@kml-ts/parser`                                   |
| `@xmlez/adapter`   | 0.19.0    | MIT           | The parser, the two above and `@xmlez/adapter-sax` |
| `fflate`           | 0.8.4     | MIT           | `@kml-ts/zip-adapter-fflate`                       |
| `sax`              | 2.0.0     | BlueOak-1.0.0 | `@xmlez/adapter-sax`                               |
| `@types/geojson`   | 7946.0.16 | MIT           | `@kml-ts/geojson`, only for types                  |

- **From this repository,** it needs `@map-worker/core` as a peer dependency, as `features` does, and `@map-worker/features` for the store and the drawing.
- **`leaflet` and `@mapez/leaflet-wc`** are only for the page of the demo.

The plugin of the demo is 326 kB, or 79 kB with gzip, with all of them in it. Only the worker loads it.

## The API

A first suggestion. The names are open.

```ts
const map = await worker.use(
  kml({
    url: "/kml.js",
    files: [{ name: "storm", title: "Hurricane Ian", data: "/ian.kmz" }],
  }),
);
```

| Request  | What it does                                                       |
| -------- | ------------------------------------------------------------------ |
| `load`   | Adds a file: a URL, or a `File` or `Blob`, which the worker reads  |
| `remove` | Takes a file away, also while it is loading                        |
| `nodes`  | Gives the children of a node, a page at a time, with name and kind |
| `show`   | Shows or hides a node and all that is in it                        |
| `place`  | Gives the box of a node and the ids of its features                |

Events say how far a file is, that it is loaded or has failed, and that images of overlays or icons are missing.

- **Files have names of the application,** which are the names of their layers. The demo makes up `kml-1`.
- **The page never gets a whole file.** `nodes` has a limit, as queries have.
- **The rows of a tree stay in the demo** if `nodes` is enough for them. It has to be tried with a folder of 20,000 placemarks, which the demo has a test for. If it is too slow, the rows come into the package after all.

### Loading

Many KML files link to images on sites that do not allow requests of the page (CORS). A function cannot be sent to the worker, so the application gives it in its own plugin file, as in the demo:

```ts
import { kmlPlugin } from "@map-worker/kml/plugin";

export default kmlPlugin({ fetch: (url, init) => fetch(throughMyProxy(url), init) });
```

- **Nothing goes through a proxy by default.**
- **What cannot be loaded is no error of the file.** An overlay is drawn as an outline, and a point as a circle.
- **A KML file can make the browser load any link in it.** The documentation has to say so, for applications that show files of strangers.

## WFS

The placemarks can only be read. This needs the most work, and is hard to change after a release. Now each feature has the fields `node`, `name`, `description` and `data`, where `data` is JSON with all other values, so WFS cannot filter by one of them.

**Suggested:** each value of `ExtendedData` is a field of its own.

- **With a `Schema`,** its types are used: `int` is `integer`, `double` is `number`, `bool` is `boolean`.
- **Without one,** the field is text. Guessing numbers would turn a postal code such as `01234` into 1234.
- **`node`, `name` and `description` stay.** Data with one of these names needs another one, which is still to be chosen.
- **A placemark with several kinds of geometry stays several features,** one for each kind, since the core has no `GeometryCollection`. They have the same `node`, and the documentation says so.
- **Ground overlays are not in WFS.** They are images, not features.

**The difficulty:** a file is read in pieces, and a field can first appear in the last one. The fields are only complete once the file is loaded. Two ways:

1. Only the known fields are described while it loads, and more are added later. Queries work from the start.
2. Queries wait for the whole file. That is simple, but a file of 500 MB is drawn long before it can be queried.

The first is suggested. [The trial](#the-trial-of-the-store) shows what the store needs for it.

## Left out of the first version

- **Editing and writing KML.** An edit would have to keep all that the plugin does not know.
- **`NetworkLink`,** which loads other files. It comes [right after the first version](https://github.com/jjwtay/map-worker/issues/20), and whether `Region` is part of it is decided there.
- **Labels** of placemarks. `features` has none either, and both should get them together.
- **Heights, 3D models, tours, and screen and photo overlays.** The images of `@map-worker/view` would need the heights.
- **Saving in IndexedDB.** The application can keep the file.

## Order

All of it comes before OGC API – Tiles and – Maps, and so does `NetworkLink`. [The issue](https://github.com/jjwtay/map-worker/issues/19) has how far it is. Each step is a change of its own, with tests first.

1. **Release `kml-ts`** with what is in `vendor/`, and use it in the demo.
2. **Try the store** with files in pieces and fields that are added, on the largest suggestions of the demo. **Done:** see [the trial](#the-trial-of-the-store).
3. **`@map-worker/features/drawing`,** which the demo uses in place of the internal files. **Done,** with `addFields` of `MemoryStore`.
4. **`@map-worker/kml`:** reading, drawing, clicks, showing and hiding, with its tests, documentation and a changeset. The demo moves to `packages/kml/examples` and uses it.
5. **The fields for WFS,** before the first release.
6. **The release.**
7. **[`NetworkLink`](https://github.com/jjwtay/map-worker/issues/20),** right after it.

It is no slower than the demo: loading the buildings of San Francisco (177,023 polygons) and moving the map over them is measured before step 3 and after step 4.

**Before,** on December 28, 2026, with the built demo in headless Chromium, three times: loading takes 30.0 to 31.5 seconds. At zoom 16, the first view (25 images with 14,340 shapes in all) is there after 0.30 to 0.33 seconds, and a move to a new area (5 images) after 0.03.

## The trial of the store

On December 28, 2026, in Node.js. The placemarks of each file went into a store in the same pieces in which the file is read. It is the median of 5 rounds, or 3 for San Francisco, in milliseconds:

| File                       | Placemarks | Reading the file | As in the demo | `MemoryStore` | With a field for each value |
| -------------------------- | ---------- | ---------------- | -------------- | ------------- | --------------------------- |
| Earthquakes of 2025        | 18,271     | 1,400            | 48             | 68            | 66                          |
| Zoning of Chicago          | 15,051     | 2,700            | 119            | 131           | 187                         |
| Census blocks of New York  | 37,588     | 2,800            | 180            | 211           | 230                         |
| Buildings of San Francisco | 177,023    | 29,000           | 1,264          | 1,425         | 2,342                       |

- **`MemoryStore` is enough.** One `edit` for each piece costs 0.2 seconds more for San Francisco, and a field for each value 1.1 seconds, or 4% of reading the file. The longest piece took 17 milliseconds, so images do not wait for it.
- **Finding shapes and filtering are as fast,** since the code is the same.
- **`edit` gives the boxes** of what was added, so the package does not need `boxOf`.
- **It needed one more method,** `addFields`, which adds fields to a layer. The trial did it with a list that both had. Features from before have no value for a new field, and a query without `fields` has to give `null` for it.
- **The look of a shape stays in the package,** by its id, as in the demo.

## Open

- What is the name of a value in `ExtendedData` that is called `name`, `description` or `node`? `@kml-ts/geojson` now leaves out one that has the name of another property.
- XYZ and WMTS should work without a change, but nothing tests that yet.
- One icon or overlay that arrives late makes images outdated. For icons, the demo drops those of the whole file. Is that good enough for files with many icons?
