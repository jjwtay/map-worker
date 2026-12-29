# @map-worker/features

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
