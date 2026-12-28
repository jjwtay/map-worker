# @map-worker/core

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
