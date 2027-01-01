# @map-worker/aixm

## 0.20.0

### Minor Changes

- fdd6007: Cut lines and areas where a map ends, such as at the horizon of the earth from space, or far away from the zone of a UTM map. Before, they were torn there, or covered all of the map. Nothing is drawn or found beyond the edge any more.

  The projections of `@mapez/mapi-proj4` 0.4.0 say where their map ends, so there is nothing to change. A projection of your own can have an `edge` too. Shapes with many positions, such as the borders of all countries, are also drawn in less than half of the time on a map of half of the earth.

  A map of all of the earth with moved poles, `+proj=ob_tran`, shows only about half of it now.

  For plugins of your own, `partsAlong` of `@map-worker/toolkit/drawing` is new. It gives the parts of a line that are on the map, where `pixelsAlong` cuts nothing. `@map-worker/toolkit` needs `@mapez/geometry` now, which is installed with it.

- 52cd27c: An application can place the texts of a map on its own. `labels: false` draws an image without them, in every protocol, and `getLabels` of the WMS client gives them as data: with their font, colors and size, the places where they can go, and the one that an image has. This works for the texts of `avwx`, `cap-alerts` and `aixm`. Without `labels: false`, all maps look as before.

  For plugins of your own, `LayerPlugin` has the optional method `labels`, and `render` gets `labels: false`. In `@map-worker/toolkit/drawing`, `labelsIn` and `labelsInWorlds` give the texts that `placeLabels` has placed, and `drawLabels` and `areaPainter` leave them out. `LiveLayers` has `labels` too. For protocols of your own, there is `host.labels`.

### Patch Changes

- Updated dependencies [fdd6007]
- Updated dependencies [52cd27c]
  - @map-worker/toolkit@0.20.0
  - @map-worker/core@0.20.0

## 0.19.0

### Minor Changes

- 52f9d60: Use xmlez 0.22 and aixm-ts 0.8, which reads the AIXM files of the FAA: airports, airways, navaids and weather stations. The airways have no lines yet, only their points, and the weather stations have no symbol. The zip has to be unpacked first.
- 84af566: Draw layers in other coordinate systems, such as those of the poles, with the option `projections` of every layer plugin. It is a module of yours that lists them, with the projections of `@mapez/mapi-proj4`. Layers can also be drawn in `CRS:84`, `EPSG:900913` and `EPSG:102100`.

  Maps that repeat the world, such as web mercator, show what lies past 180 degrees, so that an image over the Pacific has both sides of it.

- 9f2863c: Draw maps where north is not up as they should be, such as those of the poles. Lines follow the parallels there. Wind barbs, holdings, localizers and the icons in KML with a heading turn with north.

  An area that a file cut at 180 degrees, such as Russia, has no outline there any more, and none along a pole. This is on all maps, also in web mercator.

  For plugins of your own, `visibleShape` of `@map-worker/toolkit/drawing` takes the place of `visibleWkb`. It gives what `drawShapes` needs of a shape: use `{ id, rule, ...seen }` in place of `{ id, rule, wkb }`. `pixelsAlong` and `northOf` are new, and `symbol` of a `SymbolReport` is called with where north is.

### Patch Changes

- ddba108: A zip file gets a clear message in `@map-worker/aixm`.

  - **`@map-worker/aixm` says that a zip has to be unpacked first.** Before, it read the zip as text, and the message was about something else, such as `maxDocumentSize`.
  - **`isZip`** of `@map-worker/toolkit/loading` says whether a file is a zip, by its first bytes. `@map-worker/kml` uses it as well.

- Updated dependencies [ddba108]
- Updated dependencies [84af566]
- Updated dependencies [9f2863c]
- Updated dependencies [a627972]
  - @map-worker/toolkit@0.19.0
  - @map-worker/core@0.19.0

## 0.18.0

### Minor Changes

- 74ab684: All layer plugins load files in the same way now, with `@map-worker/toolkit/loading`, which is new and can be used for plugins of your own.

  - **There is one type `Fetcher`,** in place of `AixmFetcher`, `AvwxFetcher`, `CapAlertsFetcher`, `GpxFetcher`, `KmlFetcher` and `ShapefileFetcher`. Each package exports it.
  - **A `fetcher` gets every link,** also those of the website of the page, but for `data:` and `blob:`. It also gets the `cache` that the download should use.
  - **A `proxy` is not used for the website of the page itself.**
  - **`cap-alerts` loads links that are relative to the feed.** They failed before.
  - **`kml` unpacks files that are compressed with gzip.**
  - **For plugins of your own,** `pixelBox`, `union` and `overlaps` of `@map-worker/toolkit/drawing` and `foundFeatures` of `@map-worker/toolkit/store` are new.

- f31a52a: The layer plugins share more of their code, and it can be used for plugins of your own:

  - **`LiveLayers`** of `@map-worker/toolkit/live` does what a plugin does with layers that load their data again and again. `drawReports` and `reportsAt` draw reports and find those at a pixel, and `refreshTime` checks how often to load.
  - **`NamedLayers` and `mapLayer`** of `@map-worker/toolkit/drawing` find layers by their names, and describe them for the core.
  - **`readableFeatures` and `fieldsOf`** of `@map-worker/toolkit/store` are for features that can only be read.

  Two layers with the same name are the same error in all of these plugins: a `MapWorkerError` with the code `DuplicateLayer`, and the message that the core has for it. In `avwx` and `cap-alerts` it was a `TypeError`.

- 47de4f6: The layer plugins that load files have the same API now. **This changes `kml` and `shapefile`:**

  - **`kml` has layers with a file each,** as `shapefile`: `kml({ layers })` in place of `files`, and `layer` in place of `file` in all requests and events. The type `KmlFile` is `KmlLayer`.
  - **The request `load` takes a list** in `kml` and `shapefile` too: `{ type: "load", layers: [layer] }`. All of it is added, or nothing.
  - **The status has one type,** `FileStatus`, which each of these packages exports. It counts the `features` in `kml` as well, and in `shapefile` in place of `shapes`. One that failed says how many features stay on the map.
  - **`kml` has the option `maxBytes`,** for each file and for the KML in a KMZ, unpacked. It is 1.5 GB when it is not given, also for KML that is not in a KMZ, which had no limit.
  - **Errors are the same in all of them:** `There is a file "a" already` and `There is no file "a"` have the code `PluginFailed` and, in `gpx`, the name of the layer. In `kml`, an unknown layer is `There is no layer "a"`, as elsewhere.
  - **For plugins of your own,** `LayerFiles`, `checkAddress` and `TooLarge` of `@map-worker/toolkit/loading` and `addAll` of `NamedLayers` are new.

### Patch Changes

- 7c6c624: All texts of the maps are placed in one way, which is new in `@map-worker/toolkit/drawing` and can be used for plugins of your own:

  - **`areaLabel` and `symbolLabel`** collect the texts, **`placeLabels`** finds a place for each, so that none covers another text or a symbol, and **`drawLabels`** draws them.
  - **Many texts are placed sooner:** 3,000 texts of areas take 5 milliseconds in place of 16.

  The maps look as before.

- be4bffe: Drawing goes through one interface for projections, which works for all kinds of maps, also for those with a pole in the middle. The maps look as before: `EPSG:3857` and `EPSG:4326` are still what the layer plugins offer.

  - **`projections` of `shapefile()`** replaces `projector`. Its module gives projections, such as those of `@mapez/mapi-proj4`, in place of the functions of `proj4`: `(definition) => new Proj4Projection(definition)`. The types `Projections` and `MapProjection` replace `ShapefileProjector` and `ShapefileConversion`.
  - **A position at exactly 180 degrees stays on its side** in files that are converted. It was moved to -180 before.
  - **For plugins of your own,** `projectionFrom` of `@map-worker/toolkit/drawing` makes a projection for the new `projection` of a `DrawingView`, and all painters draw with it. `importProjections` of `@map-worker/toolkit/loading` loads the module of an application.
  - **`Projection` has `project` and `unproject`** for whole positions, and `projectBox` and `unprojectBox`, in place of functions for x and y alone. `projectionOf` takes a view in place of a CRS, and `pixelsOf` gives one function for both coordinates.

- Updated dependencies [74ab684]
- Updated dependencies [7c6c624]
- Updated dependencies [f31a52a]
- Updated dependencies [be4bffe]
- Updated dependencies [47de4f6]
- Updated dependencies [23f98d8]
- Updated dependencies [15d03e9]
  - @map-worker/toolkit@0.18.0
  - @map-worker/core@0.18.0

## 0.17.0

### Patch Changes

- 7754a59: `@map-worker/aixm` reads files of up to 1 GB instead of 500 MB, unless `maxBytes` says something else.
- Updated dependencies [09c4c7b]
- Updated dependencies [7e37e08]
  - @map-worker/features@0.17.0
  - @map-worker/core@0.17.0

## 0.16.0

### Minor Changes

- ecfcee8: `@map-worker/aixm` is a new layer plugin for aeronautical data in AIXM 5.1, 5.1.1 and 5.2. It draws airspaces, routes, navaids, airports and obstacles as charts do, and applies digital NOTAMs of other files, at any date or as time goes on. It has a legend. It is not for navigation, and was tried with Donlon, the made-up country of EUROCONTROL and the FAA, but not yet with the data of a real one. `@map-worker/features/drawing` has `drawLabel` and `labelSize`, for texts of your own.

### Patch Changes

- Updated dependencies [ecfcee8]
- Updated dependencies [c6c47e9]
  - @map-worker/features@0.16.0
  - @map-worker/core@0.16.0
