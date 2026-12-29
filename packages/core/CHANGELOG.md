# @map-worker/core

## 0.17.0

No changes in this release.

## 0.16.0

No changes in this release.

## 0.15.0

No changes in this release.

## 0.14.0

No changes in this release.

## 0.13.0

No changes in this release.

## 0.12.0

### Minor Changes

- 0dcd3dc: Layers can have a legend: `getLegendGraphic` of WMS gives it as one image, or with `output: "entries"` as a list of symbols and titles. A layer plugin gives it with the method `legend`, and a server plugin asks for it with `host.legend`.

## 0.11.0

No changes in this release.

## 0.10.0

### Minor Changes

- a7d56dd: Server plugins can draw images ahead with `host.drawLater`: into the cache, while the page asks for nothing. The option `maxAheadBytes` of the cache says how much memory these can take, and `isAhead` tells a cache of your own which they are.
- 9402c9e: Layer plugins get `isAhead` in what `render` is given when nobody waits for the image yet. The KML plugin then loads the files that the map needs before those for the tiles around it.

## 0.9.0

No changes in this release.

## 0.8.0

No changes in this release.

## 0.7.0

No changes in this release.

## 0.6.0

No changes in this release.

## 0.5.0

No changes in this release.

## 0.4.0

No changes in this release.

## 0.3.0

### Minor Changes

- 18cd910: Layer plugins can have `features`, which protocols describe, query, count and edit through their `ServerHost`. An error that a bundled plugin throws as a `MapWorkerError` now keeps its code.

## 0.2.0

No changes in this release.

## 0.1.0

### Minor Changes

- The first release: a map server in a web worker. Layer plugins draw, with one cache for all, and an application asks for the images as WMS (GetMap, GetCapabilities and GetFeatureInfo) or as XYZ tiles in any grid.
