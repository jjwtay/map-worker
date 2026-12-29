# @map-worker/avwx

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
