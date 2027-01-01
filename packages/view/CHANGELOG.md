# @map-worker/view

## 0.20.0

### Minor Changes

- 52cd27c: An application can place the texts of a map on its own. `labels: false` draws an image without them, in every protocol, and `getLabels` of the WMS client gives them as data: with their font, colors and size, the places where they can go, and the one that an image has. This works for the texts of `avwx`, `cap-alerts` and `aixm`. Without `labels: false`, all maps look as before.

  For plugins of your own, `LayerPlugin` has the optional method `labels`, and `render` gets `labels: false`. In `@map-worker/toolkit/drawing`, `labelsIn` and `labelsInWorlds` give the texts that `placeLabels` has placed, and `drawLabels` and `areaPainter` leave them out. `LiveLayers` has `labels` too. For protocols of your own, there is `host.labels`.

### Patch Changes

- Updated dependencies [52cd27c]
  - @map-worker/core@0.20.0

## 0.19.0

### Patch Changes

- Updated dependencies [a627972]
  - @map-worker/core@0.19.0

## 0.18.0

### Patch Changes

- 23f98d8: `@map-worker/core/protocol` has two checks for protocols of your own: `checkDrawOptions` for the `layers`, `styles`, `pixelRatio` and `bgcolor` of a map, and `checkInfoOptions` for the `queryLayers` and `featureCount` of a question about a pixel. WMS, XYZ, WMTS and the 3D views use them, and refuse the same as before.

  `@map-worker/xyz` and `@map-worker/wmts` need the packages of wmts-ts in version 0.4.0. If you use `@wmts-ts/grid` or `@wmts-ts/parser` yourself, update them too.

- Updated dependencies [23f98d8]
  - @map-worker/core@0.18.0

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

### Minor Changes

- 4ce605e: `@map-worker/view` is new: images of a whole 3D view, which layer plugins draw for the camera of any globe.

### Patch Changes

- Updated dependencies [18cd910]
  - @map-worker/core@0.3.0
