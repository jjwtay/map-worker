# @map-worker/features

## 0.20.0

### Minor Changes

- fdd6007: Cut lines and areas where a map ends, such as at the horizon of the earth from space, or far away from the zone of a UTM map. Before, they were torn there, or covered all of the map. Nothing is drawn or found beyond the edge any more.

  The projections of `@mapez/mapi-proj4` 0.4.0 say where their map ends, so there is nothing to change. A projection of your own can have an `edge` too. Shapes with many positions, such as the borders of all countries, are also drawn in less than half of the time on a map of half of the earth.

  A map of all of the earth with moved poles, `+proj=ob_tran`, shows only about half of it now.

  For plugins of your own, `partsAlong` of `@map-worker/toolkit/drawing` is new. It gives the parts of a line that are on the map, where `pixelsAlong` cuts nothing. `@map-worker/toolkit` needs `@mapez/geometry` now, which is installed with it.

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

- a627972: Draw only what a change affects again in every coordinate system. Before, a change made all images outdated that were not in `EPSG:3857`.

  `host.invalidate` takes `areas`, a list with a `crs` and a `bbox` for each system. The event `outdated` of `features`, `gpx` and `kml` has this list now, in place of `crs` and `bbox`. A page that reads those has to take the box of its system from `areas`. One that does not know the list asks for the whole layer again, which is more than needed but never wrong.

  For plugins of your own, `OutdatedAreas.of` of `@map-worker/toolkit/drawing` gives `{ areas }` and no list of boxes: use `invalidate({ layer, ...areas.of(box, reach) })`. A change is one call, also past 180 degrees.

### Patch Changes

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

- 15d03e9: What layer plugins have in common is now in a package of its own, `@map-worker/toolkit`: drawing, stores for features, and data that is loaded again. It was in `@map-worker/features`, so an import from `@map-worker/features/drawing`, `/store` or `/live` is now one from `@map-worker/toolkit/drawing`, `/store` or `/live`.

  - **`SavedStore`** of `@map-worker/toolkit/store` is new: a store that saves every edit in the browser, for plugins of your own. `deleteSavedStore` deletes what it saved.
  - **The types for styles,** such as `FeatureStyle` and `FeatureRule`, are in `@map-worker/toolkit`. `@map-worker/features` still has them too.

### Patch Changes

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

### Minor Changes

- 09c4c7b: The layers of `@map-worker/features` and `@map-worker/shapefile` can have `styles`: other ways to draw them, each with a name, a `style` and `rules`, such as for a choice of colors. A map asks for one by its name, as with `styles` of WMS. `@map-worker/features/drawing` has `LayerStyles` for layer plugins.
- 7e37e08: The request `styles` replaces the styles of a layer that is on the map, without loading it again: `plugin.request({ type: "styles", layer, styles })`. With a mistake it is refused, and the layer keeps the styles that it had. Filters also take the value for a field with numbers or booleans as text, such as `"7"`.

### Patch Changes

- @map-worker/core@0.17.0

## 0.16.0

### Minor Changes

- ecfcee8: `@map-worker/aixm` is a new layer plugin for aeronautical data in AIXM 5.1, 5.1.1 and 5.2. It draws airspaces, routes, navaids, airports and obstacles as charts do, and applies digital NOTAMs of other files, at any date or as time goes on. It has a legend. It is not for navigation, and was tried with Donlon, the made-up country of EUROCONTROL and the FAA, but not yet with the data of a real one. `@map-worker/features/drawing` has `drawLabel` and `labelSize`, for texts of your own.
- c6c47e9: `@map-worker/features/drawing` has `symbolPainter` and `drawSymbol`, for layer plugins that draw symbols at places. They come from `@map-worker/avwx`, whose images stay the same.

### Patch Changes

- @map-worker/core@0.16.0

## 0.15.0

### Minor Changes

- 0b6aaf0: `@map-worker/features/drawing` has `prepareShape` and `visibleWkb`, for layer plugins with large shapes: they give only what can be seen of a shape in an image, so that a track or a coast with many positions is drawn far sooner. They come from `@map-worker/shapefile`, which draws the same as before.

  In `@map-worker/shapefile`, a shape is now also drawn when the box of its record in the file is wrong, in a file that is read as a whole. The heights and measures of shapes no longer stay in memory after reading.

### Patch Changes

- @map-worker/core@0.15.0

## 0.14.0

### Patch Changes

- @map-worker/core@0.14.0

## 0.13.0

### Minor Changes

- 946c291: Layer plugins can draw areas with dashes and texts, with `areaPainter` of `@map-worker/features/drawing`, and keep reports that come and go, with the new entry point `@map-worker/features/live`. The code comes from `@map-worker/avwx`, which draws the same as before.
- The first version of `@map-worker/cap-alerts`: a layer plugin that loads public alerts, such as weather warnings, keeps them up to date and draws those that are in force. Areas that only have a code get their shape from a file of the application. `areaSymbol` of `@map-worker/features/drawing` draws the symbol of an area for a legend.
- 57f79b9: Layer plugins can have rules and legends as those of `@map-worker/features`: `LayerStyle`, `checkRules` and `legendEntries` of `@map-worker/features/drawing`, and `propertyTest` of `@map-worker/features/store`.

### Patch Changes

- @map-worker/core@0.13.0

## 0.12.0

### Minor Changes

- b97da33: Layers have a legend, with an entry for each rule. A rule can have a `title` for it.

### Patch Changes

- Updated dependencies [0dcd3dc]
  - @map-worker/core@0.12.0

## 0.11.0

### Minor Changes

- 477497b: Features can be found by where they are: with `intersects`, `disjoint`, `within`, `contains` and `dwithin` in filters, also in the rules of a layer.

### Patch Changes

- @map-worker/core@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [a7d56dd]
- Updated dependencies [9402c9e]
  - @map-worker/core@0.10.0

## 0.9.0

### Patch Changes

- @map-worker/core@0.9.0

## 0.8.0

### Patch Changes

- @map-worker/core@0.8.0

## 0.7.0

### Patch Changes

- @map-worker/core@0.7.0

## 0.6.0

### Patch Changes

- @map-worker/core@0.6.0

## 0.5.0

### Minor Changes

- c80b165: `@map-worker/features/drawing` is a new entry point for layer plugins of your own that draw shapes: it has `drawShapes`, `shapesAt`, the looks and the projections. `MemoryStore` has `addFields`, for data whose fields are only known while it is read.

### Patch Changes

- @map-worker/core@0.5.0

## 0.4.0

### Minor Changes

- 27a528a: A layer of `@map-worker/features` can have `rules`: which features are drawn at which scales, and how, such as only the large cities on a map of the world. For stores of your own, `shapes` of `FeatureStore` has a new last parameter, `filters`.

### Patch Changes

- @map-worker/core@0.4.0

## 0.3.0

### Minor Changes

- 143068c: `@map-worker/features` is new: a layer plugin that loads GeoJSON, draws it, says what is at a pixel, and lets protocols query and edit it. With `persist`, it is saved in the browser.

### Patch Changes

- Updated dependencies [18cd910]
  - @map-worker/core@0.3.0
