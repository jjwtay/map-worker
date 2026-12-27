# Plan: features and WFS

A draft from a discussion on December 27, 2026. The change to the core, the package `features` and WFS are built, and the databases were tried, see [what was measured](#what-was-measured). [PLAN.md](PLAN.md) has the design that this adds to.

## Goal

A map server in the worker that stores vector data, draws it and lets the page query and edit it. The same features are drawn by WMS, XYZ and WMTS, and read and changed by WFS. After an edit, the map draws them again.

## The parts

| Package                    | Kind                 | What it has                                                         |
| -------------------------- | -------------------- | ------------------------------------------------------------------- |
| `@map-worker/core`         | Exists, changed      | Passes queries and edits from server plugins to layer plugins       |
| `@map-worker/features`     | Layer plugin, new    | The layers, the store interface, the memory store and the renderer  |
| `@map-worker/wfs`          | Server plugin, new   | Turns the operations of WFS into queries and edits, with its client |
| `@map-worker/store-kenro`  | Store, new, optional | The adapter for SQLite with kenro                                   |
| `@map-worker/store-pglite` | Store, new, optional | The adapter for PGlite with PostGIS                                 |

WMS, XYZ and WMTS are not changed: they ask for images, as they do now. The names of the two stores are suggestions.

- **`features` knows no protocol, and `wfs` has no data.** An application can draw GeoJSON without WFS, and other layer plugins, such as one for KML, can offer their features to WFS, also when they are read-only.
- **All of it is in this repository,** since the core, the store interface and WFS change together at first. `AGENTS.md` has one package for the core and one for each protocol. These are an agreed exception, and the change that adds `features` updates that rule.
- **The databases have packages of their own,** so that nobody gets their download or the GPL without choosing it. The memory store is in `features`, which works without another package.
- **`features` has more entry points:** `@map-worker/features/store` with the store interface and the memory store, without the rest, and `@map-worker/features/sql` with the code that both databases share.

```ts
const parcels = await worker.addPlugin({ url: featuresUrl, options });

const wmsClient = await worker.addProtocol(wms());
const wfsClient = await worker.addProtocol(wfs());
await wmsClient.addLayers(parcels);
await wfsClient.addLayers(parcels);

await wfsClient.transaction({ insert: [parcel] });
```

The names are examples.

## The change to the core

**Built** on the branch `feature-queries`. The types are in `packages/core/src/feature-types.ts`. Plugins that exist keep working.

- **A layer plugin gets one optional property,** `features`, that describes, queries, counts and edits. Without `edit`, its features can only be read.
- **A server plugin reaches it through its `ServerHost`.** As with `draw`, only for layers that were added to the protocol.
- **They know nothing of WFS,** so that OGC API – Features can use them later.
- **`checkLayers` of `wfs` refuses a plugin without `features`,** and says why.

### What the core does

- It checks that the layer was added to the protocol, that its plugin has `features`, and that the layer has the filters and fields that are asked for. So plugins do not have to.
- It stops waiting when a request is aborted or its time is over, as for `featureInfo`. **An edit that has started is not stopped:** after a `Timeout` it can still have been made.
- New codes of errors: `FeaturesNotSupported`, `NotEditable`, `InvalidFilter`, `InvalidFeature` and `FeatureNotFound`.

### Reasons

- **GeoJSON geometries here, and binary ones between a store and the renderer.** A plugin for KML should not have to write WKB to offer its features, and `limit` keeps the answers small. It was measured in a built application, with 100,000 polygons of 9 points: a page of 1,000 features blocks the browser's page for 3 ms in Chromium and 5 in Firefox, one of 10,000 for 11 and 33 ms, and one of 50,000 for 66 and 119. So it stays, and `maxCount` is 10,000.
- **All edits of one call are for one plugin.** Two plugins cannot be changed completely or not at all, so the core refuses edits for the layers of several.
- **The plugin calls `invalidate`,** since only it knows how far a line or icon reaches past its feature.
- **The area has to be in the CRS of the map.** `invalidate` drops all images of the layer when their CRS is not that of the area. So `features` gives it in web mercator, and not in degrees. When a layer is shown in several CRSs, an edit drops all of its images in the others.
- **`dwithin` is in meters,** as people expect. The databases were only tried with degrees, so how each does it in meters is still to be found out.
- **Two people who edit the same feature:** the last one wins. A version for each feature can be added later.

## WFS

- **Typed operations, no XML.** The client takes objects and gives features as GeoJSON-like objects, since nothing leaves the browser. `wfs-ts` has the types to look at first.
- **Real requests and GML are left out of the first version.** They would only be for existing WFS clients, which need a custom fetch or a service worker, since a web worker has no URL. Programs outside of the browser could never reach it.
- **Operations:** list the feature types, describe their fields, get features by id, box, filter, sorting and page, count them, and transactions with insert, update and delete.
- **Limits from the start:** a maximum count, paging and a choice of fields, since copying many features to the page blocks it.
- **Server plugins are one file that imports only types.** So filters are run by the store and not by `wfs`.

## Stores

`features` talks to a store through one interface, all of it async: describe, query, count and edit. It has no SQL in it. A store says which filters it supports; others are refused with a clear error. A group of edits is applied completely or not at all.

A store is chosen by the URL of its module, since a database object cannot be sent to a worker:

```ts
options: { store: { url: storeUrl, options: { database: "parcels" } } }
```

This option comes with the first database. The interface is `FeatureStore` in `packages/features/src/store-types.ts`. It also gives the shapes to draw, as WKB and for several boxes at once.

| Store            | For                                            | Download, compressed          | License                                      |
| ---------------- | ---------------------------------------------- | ----------------------------- | -------------------------------------------- |
| Memory, default  | Showing and editing, with simple filters       | Small                         | MIT                                          |
| SQLite and kenro | Spatial queries. Suggested first, if it passes | 1.3 MB, with SQLite           | MIT or Apache-2.0                            |
| PGlite, PostGIS  | Everything that PostGIS has                    | 25 MB, of which PostGIS is 20 | Apache-2.0; the PostGIS package also has GPL |

- **Memory** has a spatial index, and filters by box and comparison. It is empty after a reload, unless it is told to save.
- **The two databases share the code that writes SQL.** An adapter opens its database, runs the SQL and has the differences.
- **One set of tests runs against every store.**
- **kenro calls itself unstable** and not recommended for production (0.4.0).
- **PGlite has one connection,** so queries wait for each other. It is saved in IndexedDB; its OPFS storage does not work in Safari. Its PostGIS package is never a dependency of the others, because of the GPL.
- **Not planned:** pgrust (AGPL, no npm package or spatial functions found) and kvist (no browser build found). Each could become an adapter later.

### Saving the memory store

An option saves it in IndexedDB, under a name: `{ persist: "parcels" }`. It is off by default.

- **Memory stays what is queried and drawn from.** IndexedDB is only read at the start, so everything has to fit in memory.
- **Each group of edits is saved in one transaction of IndexedDB,** with only the features that changed. The edit is done when it is saved. When that fails, such as without space, the edit fails too and nothing changes.
- **The `data` of a layer is only loaded when nothing was saved of it,** so that it does not replace the edits. `deleteSavedFeatures` starts again.
- **Edits are made one group after the other,** and are only seen once they are saved.
- **One tab at a time in the first version.** Two tabs would each have a copy and not see the edits of the other. The second gets a clear error.
- **The browser can delete it** when space runs out. The page can ask it not to, with `navigator.storage.persist()`, so the documentation has to say so. It is no backup.
- **It was measured** in a built application, with 100,000 polygons of 9 points. The first start, which saves all of them, takes 4.3 seconds in Chromium and 13.4 in Firefox; the next ones 2.1 and 1.2. Without saving it is 0.7 and 1.2. An edit takes 1 ms, and one of 1,000 features 60 and 157.

### Who can use a store

**Each store has one owner, and everyone else goes through the core.**

- **Server plugins never touch a store.** They use the query and edit methods of the core, and do not know which store there is. A later OGC API – Features works the same way.
- **Other layer plugins can make a store of their own,** such as one for KML or AIXM, from `@map-worker/features/store`. They get the index, the filters and the edits with it.
- **Two layer plugins never share a live store.** Plugins cannot reach each other, one would not know that an edit of the other made its images outdated, and PGlite allows only one instance for a database in IndexedDB.
- **Data that belongs together is in one `features` plugin,** as several layers with one store. Each layer still has its own style, and is offered to protocols separately.

## What was measured

On December 27, 2026, in a module worker in Chromium (Playwright 1.66.1, in Docker on Linux), with kenro 0.4.0 on the official SQLite and PGlite 0.6.4 with PostGIS. 100,000 polygons of 12 points, in milliseconds. "Memory" is a simple grid index, for comparison. A screen is 40 tiles of 256 pixels, read as WKB and drawn, without the cache. Files came from the same computer, so the download is not in it.

|                                            | Memory    | kenro | PGlite |
| ------------------------------------------ | --------- | ----- | ------ |
| First start                                | 0         | 120   | 5,300  |
| Load all                                   | 77        | 2,050 | 3,430  |
| Features in a small box (about 300)        | 0.1       | 2.8   | 5.6    |
| `ST_Intersects` with a circle of 40 points | -         | 199   | 9      |
| `ST_DWithin`                               | -         | 7     | 1.3    |
| Screen with 27,780 shapes                  | 87        | 281   | 503    |
| One edit, not saved                        | under 0.1 | 0.1   | 0.2    |

- **The two gave the same counts** for a box, `ST_Intersects`, `ST_Within` and `ST_DWithin`, also in Firefox and WebKit with 10,000 polygons. Both undid a failed transaction.
- **kenro saves in OPFS:** 8 ms for an edit, no slower to read, and open again in 0.12 seconds. It also worked in Firefox and WebKit.
- **kenro is slow at exact tests of many shapes,** about 20 times slower than PostGIS here.
- **PGlite saves in IndexedDB after every query, also one that only reads.** With 10,000 polygons a query took 25 ms instead of 1, a screen 1 second instead of 0.08, and an edit 90 ms. A query for each tile is too slow there: ask once for the whole screen, or keep the shapes in memory.
- **`relaxedDurability` loses data.** `close()` did not wait for what was not saved yet, and after a reload the tables were gone. Do not use it.
- **PGlite in OPFS** was as fast as in memory, with 1.5 ms for an edit. It worked in the WebKit of Playwright, which is not Safari; its documentation says that Safari cannot. In Firefox the first start took 27 seconds, with other tests running.
- **PGlite needs about 2 seconds to open again.**
- **Not tried:** real Safari, phones, large shapes, use of memory, and a slow network. In WebKit, one test of PGlite in IndexedDB did not end within 60 seconds, with others running.

For the store interface: features leave a store as binary coordinates in bulk, not as GeoJSON, and it can be asked for several boxes at once.

## Coordinates

- **Features are stored as longitude and latitude,** as GeoJSON has them.
- **`features` converts them to web mercator itself.** For any other CRS, the application supplies a function.

## Drawing

- A simple canvas renderer for polygons, lines and points, apart from the store, with fill, line and point styles. The planned library for polygons can replace it, and `sld-ts` can bring styles later.
- Clicks work through `featureInfo`, as in every plugin.
- While a shape is dragged, the map draws it, and one transaction saves it at the end.
- kenro is fast enough to draw from. For PGlite, `features` keeps the shapes on screen in memory.

## Order

1. **Try the databases.** **Done:** see [what was measured](#what-was-measured).
2. **The core,** with the new methods, tested with a small plugin. **Done.**
3. **`features`** with the memory store and the renderer, shown by WMS. **Done.** Saving in IndexedDB comes after transactions.
4. **`wfs`** for reading. **Done.**
5. **Transactions,** and a demo in which an edit changes the images of WMS. **Done:** `npm run demo`.
6. **Saving the memory store** in IndexedDB. **Done.**
7. **The kenro store,** and then **the PGlite store,** which is for those who need all of PostGIS.

All of this comes before OGC API – Tiles and – Maps, which are next in `PLAN.md`: OGC API – Features needs the same methods of the core.

Later: several tabs on one saved store, real WFS requests with XML, and syncing with a server.

## Open

- `invalidate` has no margin in pixels. A point or line reaches into the image beside it, so `features` makes the outdated area larger, by what that is in the coarsest image that it has drawn. That is right, but drops more images than needed after the map was zoomed out. A `margin` in the `OutdatedArea` of the core would be exact.
- How does the function for another CRS get into the worker? A function cannot be sent to it, so probably as the URL of a module, like a store.
