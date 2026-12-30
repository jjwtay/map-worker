# Plan

Agreed on December 26, 2026. It is the part of the roadmap of [wms-ts](https://github.com/jjwtay/wms-ts) that is about this repository. The libraries that read and write a protocol, `wms-ts` and later `wmts-ts` and `ogcapi-ts`, have repositories of their own. The workers here use them, never the reverse.

## A universal map worker

This repository, with the npm scope `@map-worker`, has a map server that runs in a web worker. Its core knows no protocol. Two kinds of plugins are loaded into it:

- **Layer plugins** draw the map. They do not know which protocol asked.
- **Server plugins** turn a request into a drawing job. Each has a class in the worker, and a typed client on the page.

One worker can answer several protocols with the same instances of the layer plugins, so their data is loaded once. The core loads the plugins, and handles drawing, the cache, cancelling and messages. The interface for server plugins stays unstable until WMS, XYZ and WMTS work with it.

## Layer plugins

Every plugin satisfies the `LayerPlugin` of the core, and nothing else: `layers()` and `render()`, and optionally `init`, `featureInfo`, `onMessage`, `onRequest` and `dispose`. A plugin knows no protocol, and imports nothing from a protocol package.

`layers()` gives a small `MapLayer` instead of the `Layer` of WMS, with facts about the layer only: a name, a title and the CRSs, and optionally bounds, styles, scale limits, whether it can be queried, and layers inside of it, which also have its CRSs and styles. Names are unique in a worker.

The core has the loading of plugins, the list of layers, drawing and stacking, clicks, the cache, cancelling, messages and errors. A protocol package has its capabilities, its requests and rules, and its client on the page.

## The client

Loading a plugin and offering its layers in a protocol are two steps. A plugin is loaded once, so its data is in memory once, and a message to it changes what every protocol shows. Each protocol gets a reference to it, with the details that only that protocol needs:

```ts
const worker = new MapWorker({ cache: { maxBytes: 256 * 1024 * 1024 } });
const districts = await worker.addPlugin({ url, options });

const wmsClient = await worker.addProtocol(wms());
await wmsClient.addLayers(districts);

const wmtsClient = await worker.addProtocol(wmts());
await wmtsClient.addLayers(districts, { grids: [webMercatorQuad, nasaArctic] });
```

- `MapWorker` has the plugins, messages, events, errors and the settings of the cache. The client of a protocol has only its layers and requests, and the events that are about its layers.
- `addProtocol` gives the typed client of the protocol, which takes its own options, such as the title in the capabilities of WMS. An application loads only the protocols that it adds.
- The application chooses which layers each protocol has. When a plugin that was added gets more layers later, those follow.
- **A missing detail never breaks the worker.** The protocol uses a default when there is a sensible one, such as the usual grid of web mercator for WMTS. Otherwise `addLayers` says why it cannot offer the layer, such as XYZ for a plugin that is only in `EPSG:3413`, when its grid is that of web mercator. The other protocols are not affected.

## Tile grids

One plain object describes any grid, so nothing assumes web mercator, tiles of 256 pixels, or scales that double:

```ts
interface TileGrid {
  id: string; // "WebMercatorQuad"
  crs: string; // "EPSG:3857"
  levels: readonly {
    id: string; // "5"; WMTS allows any name
    resolution: number; // units of the CRS per pixel
    corner: readonly [x: number, y: number]; // top left, always x first
    tileSize: readonly [width: number, height: number];
    size: readonly [columns: number, rows: number];
  }[];
}
```

- It lives in `@wmts-ts/grid`, a small package without dependencies, with the function that turns a tile into a box. `wmts-ts` uses it, and so do the packages for XYZ and WMTS of `map-worker`. It has to exist before XYZ; the rest of `wmts-ts` does not.
- The grid of web mercator and those of NASA GIBS for `EPSG:3413` and `EPSG:3031` come ready-made: tiles of 512 pixels, from the corner -4194304, 4194304. A helper builds others from a CRS, bounds, the size of a tile and the number of levels.
- WMTS writes the corner in the axis order of the CRS. Its parser turns it into x first.
- A tile is `{ z, x, y }` or `{ level, column, row }`, for XYZ and WMTS alike. `z` is the zoom of all maps in web mercator, and the position of the level in other grids: `findTile` of `@wmts-ts/grid` has the rule.
- XYZ takes one grid, `xyz({ grid })`, and uses that of web mercator without one. For several grids, add it several times.

## One cache

The core has one cache with one memory limit for all protocols, and drops what was used longest ago. An application can still bring its own cache, turn it off, or skip it for a single request.

- **Protocols give the box, and the core makes the key.** A protocol turns its request into layers, styles, a CRS, a box and a size. The key has everything that affects the picture, so a tile that was drawn for XYZ also answers WMTS or WMS when all of it is the same.
- **The box is rounded for the key only,** to about a hundredth of a pixel, as the worker does already. Protocols and map libraries that calculate the same box a little differently then share the image.
- **One function turns a tile into a box,** for XYZ and WMTS alike.

## Left out of the first version

- **TMS**, which counts the rows from the bottom. It can become an option of XYZ, named `scheme` as in TileJSON, when somebody needs it. Map libraries can flip the rows themselves.
- **TileJSON**, since an application adds the layers itself and has nothing to discover.

## 3D views

A plugin can draw for the camera of a 3D globe, on a canvas over the whole screen. This needs no change to the core. A demo with Cesium and KML files came first. It is archived in MapEZ, as the tag [`archive/wms-worker-demo`](https://github.com/jjwtay/MapEZ/tree/archive/wms-worker-demo).

- **The camera is a message.** The client of `@map-worker/view` sends `{ type: "view", camera }` to the plugins that were added to it, right before each request. The core draws as usual, with `"SCREEN"` as the CRS and the screen in pixels as the box, and never from the cache.
- **They stay ordinary layer plugins.** They import the type of that message and `SCREEN` from `@map-worker/view/plugin`, which is the only exception to the rule that a plugin imports nothing from a protocol package.
- **It knows no globe.** The camera is a type parameter that only needs a width and a height.
- **Left out of the first version:** several globes on one worker, which would need named views, and what is at a pixel.
- **Elsewhere:** `@mapez/cesium-overlay` of MapEZ hides and redraws the canvas, `@mapez/mapi-cesium-worker` finds the pixels, and the library that draws polygons gets the walls, the sorting and the cutting.

## Moving the worker

`@wms-ts/worker` came here from `wms-ts` with its history.

1. The worker is here as it was, and all of its tests pass. **Done.**
2. The pull requests that it was made in, [#54](https://github.com/jjwtay/wms-ts/pull/54) and [#55](https://github.com/jjwtay/wms-ts/pull/55) of `wms-ts`, are closed without merging them. **Done.**
3. The worker is split into `@map-worker/core` and `@map-worker/wms`, and its tests pass with the new API. **Done.**

## Drawing ahead

[DRAWAHEADPLAN.md](DRAWAHEADPLAN.md) has how it is built. It replaces what is said here of the cache: that decides on its own how many of these images it keeps.

Drawing the tiles just outside of the screen, while the worker is idle, is up to the server plugins for tiles: WMTS and XYZ. WMS has nothing of it, and the core does not know that it exists.

- **The server plugin chooses the tiles:** one ring around those that were last asked for, never past the edge of the grid. WMTS and XYZ share the code for it.
- **It is off by default,** since it takes battery and processor time for tiles that may never be seen: `xyz({ drawAhead: true })`.
- **Other zoom levels are not drawn ahead at first.** Measure the ring with the pan test of the demo before deciding on them.

The core only has background jobs, which any server plugin can use. It has to be the core, since a server plugin does not see the requests of the others. A background job:

- runs only when no other request waits, and is stopped when one arrives. That needs a layer plugin that yields; one that does not makes the request wait, and the documentation has to say so;
- can fill a quarter of the cache at most, and does not run without a cache.

## The demo

The demo and its polygons plugin were for testing only. They are archived in MapEZ, as the tag [`archive/wms-worker-demo`](https://github.com/jjwtay/MapEZ/tree/archive/wms-worker-demo).

Later, a universal library that draws polygons is planned, which a layer plugin would use, and several other libraries like it. They are not part of this roadmap yet.

## The first release

`map-worker` is released early, as `0.1.0`, with WMS and XYZ. WMTS follows in the next release.

- **In it:** the core with layer plugins, the cache, clicks, messages and cancelling; GetMap, GetCapabilities and GetFeatureInfo of WMS; XYZ on `@wmts-ts/grid`, which leaves clicks to WMS; documentation with a plugin that is a class and one that is a closure.
- **Later:** background jobs and drawing ahead, GetLegendGraphic, WMTS and OGC API. [LEGENDPLAN.md](LEGENDPLAN.md) has the plan for legends, and why there is no DescribeLayer.

Before it is published:

1. All tests of the worker as it is now pass, with new ones for XYZ. **Done.**
2. The browser tests pass in Firefox and WebKit too, not only in Chromium. **Done.**
3. The pan test of the demo is no slower than before the move. **Done:** with 307,700 polygons, a new area takes 0.55 seconds and one from the cache 0.02 to 0.05, both before and after, and XYZ is as fast as WMS.

## Cleaning up

Agreed on December 29, 2026, after version 0.17.0. Seven layer plugins were made in a short time, and nobody uses the packages yet, so this is the time to put together what is there several times and to change what does not fit. All of it is one release, 0.18.0. Each step is a pull request of its own, and the maps look the same after it, unless a step says otherwise. Images, clicks and legends of all plugins from version 0.17.0 are compared after each step.

1. **The package `@map-worker/toolkit`** gets what the plugins share: drawing, the stores, data that is loaded again, and the types for styles. `features` is then a plugin like the others. **Done.**
2. **One of each helper:** downloads with a proxy or a `fetcher`, pauses, drawing again at most so often, reading a file in parts, and clicks. There is one type `Fetcher`. A `fetcher` gets every request but those for `data:` and `blob:`. A proxy does not get those for the website itself. Links in a feed of alerts are relative to the feed. **Done.**
3. **`LiveLayers`,** one object for `avwx` and `cap-alerts`, with what both do for data that is loaded again. It is no base class, and what they load stays apart. The helpers for finding layers, for features that can only be read, and for reports are shared too. **Done.**
4. **An interface for projections** that does not assume that x depends on the longitude alone. Those for `EPSG:3857` and `EPSG:4326` stay built in, and others come from a module of the application with `@mapez/mapi-proj4`, which also replaces the `projector` of `shapefile`. This step has the interface only, and `shapefile` uses it for its files. It is tested with every projection that proj4js has: there and back, and that boxes have all in them that they should. `@mapez/mapi` and `@mapez/mapi-proj4` have to be on npm before the release, since the documentation says to install them. Until then they are in `vendor/`. **Done.**
5. **One way to place labels,** that of `aixm`, in three parts: collecting them, finding their places, and drawing. For weather and alerts, the smallest area still goes first. Symbols that leave out others use the same search for neighbors. **Done.**
6. **Large files are split,** such as `loaded-file.ts` of `kml` and of `shapefile`. 250 lines of code are a goal, which is looked at now and then, and no rule of the linter. **Done.** No file imports itself through others any more, types included.
7. **The same API in all plugins.** This breaks it. **Done.**
   - `kml` has `layers` with a file each, as `shapefile` has. `load` takes a list in all plugins, and adds all of it or nothing.
   - `name` is for layers, and `id` for the files in one. Errors about them have the same codes and words, such as `DuplicateLayer`.
   - The status of a layer or file has one type, and counts its `features`: `FileStatus` of the toolkit. `avwx` keeps `reports`, and `cap-alerts` keeps `alerts`.
   - `kml` gets the option `maxBytes` too.
8. **Two checks in `@map-worker/core/protocol`,** for the options of an image and of a click, which four protocols have. The box of a tile and the size of its pixels go to `@wmts-ts/grid`. The code that draws ahead stays in `xyz` and `wmts`, since a server plugin is one file.
9. **The demos share a folder,** which is no package: legends, dropping files, building, and the styles of the page. Each keeps its own `main.ts`.
10. **A `DESIGN.md` for each package** that has a plan: what was decided, why, and what was measured. This plan then has only what is ahead, and the others go.

Then come:

1. **All projections of proj4js,** through `@mapez/mapi-proj4`: first `EPSG:3395` and the poles with `EPSG:5041` and `EPSG:5042`, then the rest. What crosses the antimeridian or goes around a pole is up to a small package `@mapez/geometry`, which `avwx-ts` and `cap-alerts-ts` can use as well.
2. **Labels for applications that place them on their own:** `labels: false` leaves them out of an image, and `getLabels` gives them with their size, their priority and the places where they can go. After that [#87](https://github.com/jjwtay/map-worker/issues/87).
3. **3D globes,** [#97](https://github.com/jjwtay/map-worker/issues/97).

## Order

The protocols of the worker come in this order:

1. **WMS**, which works already, so it shows that the new core loses nothing.
2. **XYZ**, which is small and needs only `@wmts-ts/grid`, so it is the first test that the core knows no protocol.
3. **WMTS**, once `wmts-ts` has its types and tile grids. **Done,** without a change to the core.
4. **OGC API – Tiles and – Maps**, with `ogcapi-ts`. The layer plugin for KML and its network links come before it: see [KMLPLAN.md](KMLPLAN.md).
