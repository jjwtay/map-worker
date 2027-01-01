# @map-worker/avwx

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

- 84af566: Draw layers in other coordinate systems, such as those of the poles, with the option `projections` of every layer plugin. It is a module of yours that lists them, with the projections of `@mapez/mapi-proj4`. Layers can also be drawn in `CRS:84`, `EPSG:900913` and `EPSG:102100`.

  Maps that repeat the world, such as web mercator, show what lies past 180 degrees, so that an image over the Pacific has both sides of it.

- 9f2863c: Draw maps where north is not up as they should be, such as those of the poles. Lines follow the parallels there. Wind barbs, holdings, localizers and the icons in KML with a heading turn with north.

  An area that a file cut at 180 degrees, such as Russia, has no outline there any more, and none along a pole. This is on all maps, also in web mercator.

  For plugins of your own, `visibleShape` of `@map-worker/toolkit/drawing` takes the place of `visibleWkb`. It gives what `drawShapes` needs of a shape: use `{ id, rule, ...seen }` in place of `{ id, rule, wkb }`. `pixelsAlong` and `northOf` are new, and `symbol` of a `SymbolReport` is called with where north is.

### Patch Changes

- 52f9d60: Use avwx-ts 0.6 and xmlez 0.22. The Aviation Weather Center finds weather inside of other words, such as hail (`GR`) in `GRID29013KT`, which gave hail at the South Pole. Weather that is not in the text of a report is left out now, and counts as one of the `problems` in the status.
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

### Patch Changes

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

- 56c99fb: Use avwx-ts 0.2.0 and shapefile-ts 0.8.1, which reads the tables of shapefiles faster.
- Updated dependencies [09c4c7b]
- Updated dependencies [7e37e08]
  - @map-worker/features@0.17.0
  - @map-worker/core@0.17.0

## 0.16.0

### Patch Changes

- c6c47e9: `@map-worker/features/drawing` has `symbolPainter` and `drawSymbol`, for layer plugins that draw symbols at places. They come from `@map-worker/avwx`, whose images stay the same.
- Updated dependencies [ecfcee8]
- Updated dependencies [c6c47e9]
  - @map-worker/features@0.16.0
  - @map-worker/core@0.16.0

## 0.15.0

### Patch Changes

- Updated dependencies [0b6aaf0]
  - @map-worker/features@0.15.0
  - @map-worker/core@0.15.0

## 0.14.0

### Patch Changes

- @map-worker/core@0.14.0
  - @map-worker/features@0.14.0

## 0.13.0

### Patch Changes

- 946c291: Layer plugins can draw areas with dashes and texts, with `areaPainter` of `@map-worker/features/drawing`, and keep reports that come and go, with the new entry point `@map-worker/features/live`. The code comes from `@map-worker/avwx`, which draws the same as before.
- Updated dependencies [946c291]
- Updated dependencies
- Updated dependencies [57f79b9]
  - @map-worker/features@0.13.0
  - @map-worker/core@0.13.0

## 0.12.0

### Minor Changes

- 7c5d515: All layers have a legend, which says what their colors and symbols mean.

### Patch Changes

- Updated dependencies [b97da33]
- Updated dependencies [0dcd3dc]
  - @map-worker/features@0.12.0
  - @map-worker/core@0.12.0

## 0.11.0

### Patch Changes

- Updated dependencies [477497b]
  - @map-worker/features@0.11.0
  - @map-worker/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [a7d56dd]
- Updated dependencies [9402c9e]
  - @map-worker/core@0.10.0
  - @map-worker/features@0.10.0

## 0.9.0

### Patch Changes

- @map-worker/core@0.9.0
  - @map-worker/features@0.9.0

## 0.8.0

### Patch Changes

- @map-worker/core@0.8.0
  - @map-worker/features@0.8.0

## 0.7.0

### Minor Changes

- cc67d5a: `@map-worker/avwx` is new: a layer plugin that shows the weather for aviation. It loads the SIGMETs, G-AIRMETs, PIREPs and METARs of the Aviation Weather Center in the worker, through a proxy or a function of yours, keeps them up to date, and draws them with the symbols of avwx-ts. Clicks and WFS find the reports. It is not official, and does not replace a weather briefing.

### Patch Changes

- @map-worker/core@0.7.0
  - @map-worker/features@0.7.0
