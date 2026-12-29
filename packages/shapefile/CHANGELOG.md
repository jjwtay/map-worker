# @map-worker/shapefile

## 0.13.0

### Minor Changes

- 6719e52: New package: a layer plugin that shows shapefiles. It reads them in the worker, large ones on a server only in the parts that the map needs, with other files for other scales. It draws them by rules, and finds records for clicks and for WFS. Other coordinate systems work with a module of yours, such as with `proj4`.

### Patch Changes

- Updated dependencies [946c291]
- Updated dependencies
- Updated dependencies [57f79b9]
  - @map-worker/features@0.13.0
  - @map-worker/core@0.13.0
