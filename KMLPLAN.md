# Plan: KML

A draft from a discussion on December 27, 2026. The [package](packages/kml) has all of it since 0.5.0, and [network links](#network-links) came after it: 0.6.0 loads them once, 0.8.0 refreshes them by time, and the next release loads them by their regions. The [viewer](packages/kml/examples/viewer) is its demo. [PLAN.md](PLAN.md) has the design that this adds to, and [WFSPLAN.md](WFSPLAN.md) that of features.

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

**Done:** 0.11.0 has `kmzStyleResolver` and the option `severalHoles`, which the package needs. The build in `vendor/` is gone. Links of icons in styles of other files of a KMZ start from the main file now, so an icon with the same name in another folder is not taken for them.

## Dependencies

Agreed on December 27, 2026, as `AGENTS.md` asks for with runtime dependencies:

| Package                      | Version         | License | What it is for                                  |
| ---------------------------- | --------------- | ------- | ----------------------------------------------- |
| `@kml-ts/parser`             | 0.11.0 or later | MIT     | Reads KML in pieces, and finds the styles       |
| `@kml-ts/geojson`            | 0.11.0 or later | MIT     | Turns placemarks into GeoJSON                   |
| `@kml-ts/zip-adapter-fflate` | 0.11.0 or later | MIT     | Opens KMZ files                                 |
| `@xmlez/adapter-sax`         | 0.18.0 or later | MIT     | Reads XML in a worker, which has no `DOMParser` |

They bring these with them:

| Package            | Version   | License       | Needed by                                          |
| ------------------ | --------- | ------------- | -------------------------------------------------- |
| `@kml-ts/kml22-gx` | 0.11.0    | MIT           | `@kml-ts/parser`                                   |
| `@kml-ts/kml23`    | 0.11.0    | MIT           | `@kml-ts/parser`                                   |
| `@xmlez/adapter`   | 0.19.0    | MIT           | The parser, the two above and `@xmlez/adapter-sax` |
| `fflate`           | 0.8.4     | MIT           | `@kml-ts/zip-adapter-fflate`                       |
| `sax`              | 2.0.0     | BlueOak-1.0.0 | `@xmlez/adapter-sax`                               |
| `@types/geojson`   | 7946.0.16 | MIT           | `@kml-ts/geojson`, only for types                  |

- **From this repository,** it needs `@map-worker/core` as a peer dependency, as `features` does, and `@map-worker/features` for the store and the drawing.
- **`leaflet` and `@mapez/leaflet-wc`** are only for the page of the demo.

The plugin of the demo is 326 kB, or 79 kB with gzip, with all of them in it. Only the worker loads it.

## The API

**Done.** [The README](packages/kml/README.md) has it. What was decided on the way:

- **`status` is one event and one request** for how far a file is, so a page that listens too late can still ask.
- **`nodes` is enough for the tree,** so its rows stay in the viewer. It shows a folder with 20,000 placemarks by asking for the 20 or so that can be seen.
- **`proxy` and `fetcher` are the ways to load from other sites,** and not a plugin file with a function, as this plan had it. The plugin for weather that is planned takes the same two. `fetcher` is the URL of a module that the worker imports, so an application needs no plugin file for it.

## WFS

**Done:** each value of `ExtendedData` is a field of its own, and [the README](packages/kml/README.md) says which there are. The placemarks can only be read. This is hard to change after a release, so these are the reasons:

- **The types are those of a `Schema`.** Without one the field is text, since guessing numbers would turn a postal code such as `01234` into 1234.
- **It costs no time that can be seen:** San Francisco loads in 31.6 seconds, where it was 31.1.
- **`node`, `name` and `description` are the same in every file.** Data with one of these names gets `data.` in front, whether the placemark has a name or not. So a name never depends on what else is in the file.
- **What KML itself says has `kml.` in front,** such as `kml.address`. Files of cities often have data that is called `address`, and that keeps its name.
- **The field `data` is gone,** which had all values as JSON.
- **The type of a field never changes,** as a query can have used it. All schemas that are known when a field is added count for it. What does not fit later is `null`, and a problem in the status.
- **Fields are added while the file loads,** so queries work from the start. A file of 500 MB is drawn long before it is read.
- **There are up to 1000,** since each feature has a value for each of them. A file with another name in each placemark would fill the memory.
- **A placemark with several kinds of geometry stays several features,** one for each kind, since the core has no `GeometryCollection`. They have the same `node`.
- **Ground overlays are not in WFS.** They are images, not features.

## Network links

Agreed on December 28, 2026, for [the issue](https://github.com/jjwtay/map-worker/issues/20). A `NetworkLink` loads another file into the one that has it: the same layer, the same tree and the same fields for WFS.

- **When a link loads:** one that is visible, right after the file that has it. One that is hidden, only when it is shown for the first time, as in Google Earth.
- **What the page sees:** a folder in the tree, which can be loading, loaded or failed. A link that fails is no failure of the file.
- **Where it loads from:** other files of the same KMZ, and the web, with the `proxy` or `fetcher` that is there already.
- **Refreshing** is by time, with `onInterval` and `onExpire`, only while the link is shown, and with a shortest interval. The new features replace the old ones in one step. When the download fails, the old ones stay.
- **WFS** has the features that are loaded now.
- **Limits:** a link back to a file that it came from is not followed, and there is a limit for the levels and for the files. A file of a stranger can make the browser load more files with this, and not only images, so an option turns links off.
- **`Region`** loads a link only when its area is on the map and large enough there. The worker knows which area it draws in which size, so the page has nothing to do for it. Large files that are split into many need it.

Each step is a pull request, with tests first:

1. **Load once,** with the states, the limits and the option. There can be a release after it. **Done:** up to 100 files and 5 levels. A link with a `Region` waits until it is shown, so that a file with thousands of them does not load them all before step 3.
2. **Refresh by time.** The hard part is to take things away: the tree and the boxes of the features can only grow now. Nodes have other numbers after a refresh, so there is an event for the page. **Done:** nodes with the same name in the same folder keep their numbers, so that what is open, hidden or selected stays.
3. **`Region`.** **Done:**
   - **Drawing depends on the scale only,** and loading also on the area. An image that asked whether the region is in it would cut the shapes that reach out of it.
   - **What was loaded stays,** and is drawn while its region has the right size. Up to 1000 files are kept, since a screen of 3840 by 2160 pixels can need about 700, and those go first that no image had for the longest time. The images that are there stay right without them, so nothing is drawn again.
   - **Only an image says what is needed,** so a link that is to be refreshed, or tried again, makes the images of its region outdated. When the map shows it, that asks for new ones.
   - **What arrives is drawn together,** first at once, and then after a pause that grows from a quarter of a second to one second. The pause is also at least as long as the drawing took, so that loading gets half of the time. Each file and image made the whole screen be drawn again before.
   - **It was tried** on December 28, 2026, with [an aerial photo of Google](http://mw1.google.com/mw-earth-vectordb/kml-samples/mv-doqq.kml) that is split into more than 900 files, in the demo in headless Chromium. Going from zoom 12 to 15 loads 141 files and 141 images. That took 8.1 seconds and 252 images of the map, and 22.8 seconds and 2,111 without the pause. Going back to a place that was loaded takes 0.2 seconds, and loads nothing. On a map of 3840 by 2160 pixels, zoom 16 needs 594 more files, which takes 47 seconds. When the pause did not wait for the drawing, it had 85 of them after 45 seconds.
   - **Regions of folders, placemarks and overlays** are part of it, since files that are split have less detail in one and more in the next.

Left out for now are links that send what is on the map to a server (`onStop`), and the changes to loaded files in `NetworkLinkControl`.

**The demo gets three files with links.** The first two are on the web, and were there on December 28, 2026:

| File                                                                                                               | What it shows                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [Storm outlooks](https://www.spc.noaa.gov/products/outlook/SPC_outlooks.kml) of NOAA                               | 8 links, one for each day. All of them can be loaded without a proxy                                                                                         |
| [Earthquakes of the week](https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week_age_link.kml) of USGS | One link that refreshes each minute, and a hidden one to a KMZ file with the tectonic plates. That one needs a proxy, since its server does not allow others |
| One made for the demo                                                                                              | Links to other files of the same KMZ, one that leads back, and one that fails                                                                                |

## Left out of the first version

- **Editing and writing KML.** An edit would have to keep all that the plugin does not know.
- **`NetworkLink`,** which loads other files. It comes [right after the first version](#network-links).
- **Labels** of placemarks. `features` has none either, and both should get them together.
- **Heights, 3D models, tours, and screen and photo overlays.** The images of `@map-worker/view` would need the heights.
- **Saving in IndexedDB.** The application can keep the file.

## Order

All of it comes before OGC API – Tiles and – Maps, and so does `NetworkLink`. [The issue](https://github.com/jjwtay/map-worker/issues/19) has how far it is. Each step is a change of its own, with tests first.

1. **Release `kml-ts`** with what is in `vendor/`, and use it in the demo. **Done.**
2. **Try the store** with files in pieces and fields that are added, on the largest suggestions of the demo. **Done:** see [the trial](#the-trial-of-the-store).
3. **`@map-worker/features/drawing`,** which the demo uses in place of the internal files. **Done,** with `addFields` of `MemoryStore`.
4. **`@map-worker/kml`:** reading, drawing, clicks, showing and hiding, with its tests, documentation and a changeset. The demo moves to `packages/kml/examples` and uses it. **Done.**
5. **The fields for WFS,** before the first release. **Done.**
6. **The release.** **Done,** as 0.5.0.
7. **[`NetworkLink`](https://github.com/jjwtay/map-worker/issues/20),** right after it. **Done.**

It is no slower than the demo: loading the buildings of San Francisco (177,023 polygons) and moving the map over them is measured before step 3 and after step 4.

**Before,** on December 28, 2026, with the built demo in headless Chromium, three times: loading takes 30.0 to 31.5 seconds. At zoom 16, the first view (25 images with 14,340 shapes in all) is there after 0.30 to 0.33 seconds, and a move to a new area (5 images) after 0.03.

**After,** on the same day, twice in turns with the old demo: 31.0 and 31.2 seconds, where the old one took 32.3 and 39.6. The first view and the moves take as long as before.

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

- One icon or overlay that arrives late makes images outdated. For icons, the demo drops those of the whole file. Is that good enough for files with many icons?
