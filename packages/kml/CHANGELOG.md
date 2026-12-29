# @map-worker/kml

## 0.17.0

### Patch Changes

- aa7253b: `@map-worker/kml` uses kml-ts 0.13 and xmlez 0.20. It reads files with a namespace that is almost right, such as `http://opengis.net/kml/2.2`. A KMZ keeps the styles of another KML file in it when that file has a value that is not right, which counts as one of the `problems` in the status.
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

- Updated dependencies [0b6aaf0]
  - @map-worker/features@0.15.0
  - @map-worker/core@0.15.0

## 0.14.0

### Patch Changes

- @map-worker/core@0.14.0
  - @map-worker/features@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [946c291]
- Updated dependencies
- Updated dependencies [57f79b9]
  - @map-worker/features@0.13.0
  - @map-worker/core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [b97da33]
- Updated dependencies [0dcd3dc]
  - @map-worker/features@0.12.0
  - @map-worker/core@0.12.0

## 0.11.0

### Minor Changes

- 477497b: Features can be found by where they are: with `intersects`, `disjoint`, `within`, `contains` and `dwithin` in filters, also in the rules of a layer.

### Patch Changes

- Updated dependencies [477497b]
  - @map-worker/features@0.11.0
  - @map-worker/core@0.11.0

## 0.10.0

### Minor Changes

- 9402c9e: Layer plugins get `isAhead` in what `render` is given when nobody waits for the image yet. The KML plugin then loads the files that the map needs before those for the tiles around it.

### Patch Changes

- Updated dependencies [a7d56dd]
- Updated dependencies [9402c9e]
  - @map-worker/core@0.10.0
  - @map-worker/features@0.10.0

## 0.9.0

### Minor Changes

- 903eedc: Network links with a `Region` are loaded once their area is on the map and large enough there, so that files which are split into thousands work. Before, they waited until they were shown with the request `show`. Folders, placemarks and overlays with a `Region` are only drawn at the scales that it says. The `bbox` of a file has the regions of its links in it, so that the map can go there before they are loaded. Files and images that arrive soon after each other are drawn together, so the map is not drawn again for each.

### Patch Changes

- @map-worker/core@0.9.0
  - @map-worker/features@0.9.0

## 0.8.0

### Minor Changes

- eac4158: Network links with the `refreshMode` `onInterval` or `onExpire` are loaded again by time, while they are shown. The new version takes the place of the old one in one step, and nodes that are there again keep their numbers. When a refresh fails, what was there stays, and the `link` of the node says why in `outdated`.

### Patch Changes

- @map-worker/core@0.8.0
  - @map-worker/features@0.8.0

## 0.7.0

### Patch Changes

- @map-worker/core@0.7.0
  - @map-worker/features@0.7.0

## 0.6.0

### Minor Changes

- bd970ee: `@map-worker/kml` loads the files that the network links of a KML file lead to, from the web or from the same KMZ. Hidden ones are loaded once they are shown. The nodes of links have a `link` that says how far they are, and there is an event `links`. **Files can load more than before:** `networkLinks: false` turns it off.

### Patch Changes

- @map-worker/core@0.6.0
  - @map-worker/features@0.6.0

## 0.5.0

### Minor Changes

- 829054f: `@map-worker/kml` is new: a layer plugin that shows KML and KMZ files. It reads them in the worker and draws them as they are meant to look, with their icons and ground overlays. The page can ask what is in a file, show and hide parts of it, and look for placemarks with WFS by the values of their `ExtendedData`.

### Patch Changes

- Updated dependencies [c80b165]
  - @map-worker/features@0.5.0
  - @map-worker/core@0.5.0
