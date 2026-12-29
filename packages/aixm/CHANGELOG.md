# @map-worker/aixm

## 0.17.0

### Patch Changes

- 7754a59: `@map-worker/aixm` reads files of up to 1 GB instead of 500 MB, unless `maxBytes` says something else.
- Updated dependencies [09c4c7b]
- Updated dependencies [7e37e08]
  - @map-worker/features@0.17.0
  - @map-worker/core@0.17.0

## 0.16.0

### Minor Changes

- ecfcee8: `@map-worker/aixm` is a new layer plugin for aeronautical data in AIXM 5.1, 5.1.1 and 5.2. It draws airspaces, routes, navaids, airports and obstacles as charts do, and applies digital NOTAMs of other files, at any date or as time goes on. It has a legend. It is not for navigation, and was tried with Donlon, the made-up country of EUROCONTROL and the FAA, but not yet with the data of a real one. `@map-worker/features/drawing` has `drawLabel` and `labelSize`, for texts of your own.

### Patch Changes

- Updated dependencies [ecfcee8]
- Updated dependencies [c6c47e9]
  - @map-worker/features@0.16.0
  - @map-worker/core@0.16.0
