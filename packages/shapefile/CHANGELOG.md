# @map-worker/shapefile

## 0.17.0

### Minor Changes

- 09c4c7b: The layers of `@map-worker/features` and `@map-worker/shapefile` can have `styles`: other ways to draw them, each with a name, a `style` and `rules`, such as for a choice of colors. A map asks for one by its name, as with `styles` of WMS. `@map-worker/features/drawing` has `LayerStyles` for layer plugins.
- 7e37e08: The request `styles` replaces the styles of a layer that is on the map, without loading it again: `plugin.request({ type: "styles", layer, styles })`. With a mistake it is refused, and the layer keeps the styles that it had. Filters also take the value for a field with numbers or booleans as text, such as `"7"`.

### Patch Changes

- 56c99fb: Use avwx-ts 0.2.0 and shapefile-ts 0.8.1, which reads the tables of shapefiles faster.
- Updated dependencies [09c4c7b]
- Updated dependencies [7e37e08]
  - @map-worker/features@0.17.0
  - @map-worker/core@0.17.0

## 0.16.0

### Patch Changes

- Updated dependencies [ecfcee8]
- Updated dependencies [c6c47e9]
  - @map-worker/features@0.16.0
  - @map-worker/core@0.16.0

## 0.15.0

### Patch Changes

- 0b6aaf0: `@map-worker/features/drawing` has `prepareShape` and `visibleWkb`, for layer plugins with large shapes: they give only what can be seen of a shape in an image, so that a track or a coast with many positions is drawn far sooner. They come from `@map-worker/shapefile`, which draws the same as before.

  In `@map-worker/shapefile`, a shape is now also drawn when the box of its record in the file is wrong, in a file that is read as a whole. The heights and measures of shapes no longer stay in memory after reading.

- Updated dependencies [0b6aaf0]
  - @map-worker/features@0.15.0
  - @map-worker/core@0.15.0

## 0.14.0

### Minor Changes

- 8f260d7: WFS finds records by their fields, with a `filter` such as `{ op: "=", field: "type", value: "Ferry Route" }`. Counts and sorting read a table from a server in fewer requests.

### Patch Changes

- @map-worker/core@0.14.0
  - @map-worker/features@0.14.0

## 0.13.0

### Minor Changes

- 6719e52: New package: a layer plugin that shows shapefiles. It reads them in the worker, large ones on a server only in the parts that the map needs, with other files for other scales. It draws them by rules, and finds records for clicks and for WFS. Other coordinate systems work with a module of yours, such as with `proj4`.

### Patch Changes

- Updated dependencies [946c291]
- Updated dependencies
- Updated dependencies [57f79b9]
  - @map-worker/features@0.13.0
  - @map-worker/core@0.13.0
