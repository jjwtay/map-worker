# @map-worker/wms

## 0.17.0

### Patch Changes

- @map-worker/core@0.17.0

## 0.16.0

### Patch Changes

- @map-worker/core@0.16.0

## 0.15.0

### Patch Changes

- @map-worker/core@0.15.0

## 0.14.0

### Patch Changes

- @map-worker/core@0.14.0

## 0.13.0

### Patch Changes

- @map-worker/core@0.13.0

## 0.12.0

### Minor Changes

- 0dcd3dc: Layers can have a legend: `getLegendGraphic` of WMS gives it as one image, or with `output: "entries"` as a list of symbols and titles. A layer plugin gives it with the method `legend`, and a server plugin asks for it with `host.legend`.

### Patch Changes

- Updated dependencies [0dcd3dc]
  - @map-worker/core@0.12.0

## 0.11.0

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

### Patch Changes

- @map-worker/core@0.5.0

## 0.4.0

### Patch Changes

- @map-worker/core@0.4.0

## 0.3.0

### Patch Changes

- Updated dependencies [18cd910]
  - @map-worker/core@0.3.0

## 0.2.0

### Patch Changes

- a816fc7: - `@map-worker/wmts` is new: tiles in one or more grids, with capabilities and what is at a pixel.
  - `@map-worker/xyz` takes a tile as `{ level, column, row }` too. `z` is now always a number: the zoom in web mercator, wherever the grid starts, and the position of the level in other grids. Nothing changes for the grids that come with `@wmts-ts/grid` or that its `tileGrid` makes. For a grid whose levels have other names, use `{ level: "far", column: 0, row: 0 }` in place of `{ z: "far", x: 0, y: 0 }`.
  - `@map-worker/wms` uses the types of wms-ts 0.15.
- @map-worker/core@0.2.0

## 0.1.0

### Minor Changes

- The first release: a map server in a web worker. Layer plugins draw, with one cache for all, and an application asks for the images as WMS (GetMap, GetCapabilities and GetFeatureInfo) or as XYZ tiles in any grid.

### Patch Changes

- Updated dependencies
  - @map-worker/core@0.1.0
