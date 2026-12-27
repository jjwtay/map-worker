# @map-worker/features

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
