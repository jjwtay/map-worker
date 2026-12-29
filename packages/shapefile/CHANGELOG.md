# @map-worker/shapefile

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
