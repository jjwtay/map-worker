# @map-worker/core

## 0.20.0

### Minor Changes

- 52cd27c: An application can place the texts of a map on its own. `labels: false` draws an image without them, in every protocol, and `getLabels` of the WMS client gives them as data: with their font, colors and size, the places where they can go, and the one that an image has. This works for the texts of `avwx`, `cap-alerts` and `aixm`. Without `labels: false`, all maps look as before.

  For plugins of your own, `LayerPlugin` has the optional method `labels`, and `render` gets `labels: false`. In `@map-worker/toolkit/drawing`, `labelsIn` and `labelsInWorlds` give the texts that `placeLabels` has placed, and `drawLabels` and `areaPainter` leave them out. `LiveLayers` has `labels` too. For protocols of your own, there is `host.labels`.

## 0.19.0

### Minor Changes

- a627972: Draw only what a change affects again in every coordinate system. Before, a change made all images outdated that were not in `EPSG:3857`.

  `host.invalidate` takes `areas`, a list with a `crs` and a `bbox` for each system. The event `outdated` of `features`, `gpx` and `kml` has this list now, in place of `crs` and `bbox`. A page that reads those has to take the box of its system from `areas`. One that does not know the list asks for the whole layer again, which is more than needed but never wrong.

  For plugins of your own, `OutdatedAreas.of` of `@map-worker/toolkit/drawing` gives `{ areas }` and no list of boxes: use `invalidate({ layer, ...areas.of(box, reach) })`. A change is one call, also past 180 degrees.

## 0.18.0

### Minor Changes

- 23f98d8: `@map-worker/core/protocol` has two checks for protocols of your own: `checkDrawOptions` for the `layers`, `styles`, `pixelRatio` and `bgcolor` of a map, and `checkInfoOptions` for the `queryLayers` and `featureCount` of a question about a pixel. WMS, XYZ, WMTS and the 3D views use them, and refuse the same as before.

  `@map-worker/xyz` and `@map-worker/wmts` need the packages of wmts-ts in version 0.4.0. If you use `@wmts-ts/grid` or `@wmts-ts/parser` yourself, update them too.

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
