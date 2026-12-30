# @map-worker/gpx

## 0.18.0

### Minor Changes

- 74ab684: All layer plugins load files in the same way now, with `@map-worker/toolkit/loading`, which is new and can be used for plugins of your own.

  - **There is one type `Fetcher`,** in place of `AixmFetcher`, `AvwxFetcher`, `CapAlertsFetcher`, `GpxFetcher`, `KmlFetcher` and `ShapefileFetcher`. Each package exports it.
  - **A `fetcher` gets every link,** also those of the website of the page, but for `data:` and `blob:`. It also gets the `cache` that the download should use.
  - **A `proxy` is not used for the website of the page itself.**
  - **`cap-alerts` loads links that are relative to the feed.** They failed before.
  - **`kml` unpacks files that are compressed with gzip.**
  - **For plugins of your own,** `pixelBox`, `union` and `overlaps` of `@map-worker/toolkit/drawing` and `foundFeatures` of `@map-worker/toolkit/store` are new.

- f31a52a: The layer plugins share more of their code, and it can be used for plugins of your own:

  - **`LiveLayers`** of `@map-worker/toolkit/live` does what a plugin does with layers that load their data again and again. `drawReports` and `reportsAt` draw reports and find those at a pixel, and `refreshTime` checks how often to load.
  - **`NamedLayers` and `mapLayer`** of `@map-worker/toolkit/drawing` find layers by their names, and describe them for the core.
  - **`readableFeatures` and `fieldsOf`** of `@map-worker/toolkit/store` are for features that can only be read.

  Two layers with the same name are the same error in all of these plugins: a `MapWorkerError` with the code `DuplicateLayer`, and the message that the core has for it. In `avwx` and `cap-alerts` it was a `TypeError`.

- 47de4f6: The layer plugins that load files have the same API now. **This changes `kml` and `shapefile`:**

  - **`kml` has layers with a file each,** as `shapefile`: `kml({ layers })` in place of `files`, and `layer` in place of `file` in all requests and events. The type `KmlFile` is `KmlLayer`.
  - **The request `load` takes a list** in `kml` and `shapefile` too: `{ type: "load", layers: [layer] }`. All of it is added, or nothing.
  - **The status has one type,** `FileStatus`, which each of these packages exports. It counts the `features` in `kml` as well, and in `shapefile` in place of `shapes`. One that failed says how many features stay on the map.
  - **`kml` has the option `maxBytes`,** for each file and for the KML in a KMZ, unpacked. It is 1.5 GB when it is not given, also for KML that is not in a KMZ, which had no limit.
  - **Errors are the same in all of them:** `There is a file "a" already` and `There is no file "a"` have the code `PluginFailed` and, in `gpx`, the name of the layer. In `kml`, an unknown layer is `There is no layer "a"`, as elsewhere.
  - **For plugins of your own,** `LayerFiles`, `checkAddress` and `TooLarge` of `@map-worker/toolkit/loading` and `addAll` of `NamedLayers` are new.

### Patch Changes

- be4bffe: Drawing goes through one interface for projections, which works for all kinds of maps, also for those with a pole in the middle. The maps look as before: `EPSG:3857` and `EPSG:4326` are still what the layer plugins offer.

  - **`projections` of `shapefile()`** replaces `projector`. Its module gives projections, such as those of `@mapez/mapi-proj4`, in place of the functions of `proj4`: `(definition) => new Proj4Projection(definition)`. The types `Projections` and `MapProjection` replace `ShapefileProjector` and `ShapefileConversion`.
  - **A position at exactly 180 degrees stays on its side** in files that are converted. It was moved to -180 before.
  - **For plugins of your own,** `projectionFrom` of `@map-worker/toolkit/drawing` makes a projection for the new `projection` of a `DrawingView`, and all painters draw with it. `importProjections` of `@map-worker/toolkit/loading` loads the module of an application.
  - **`Projection` has `project` and `unproject`** for whole positions, and `projectBox` and `unprojectBox`, in place of functions for x and y alone. `projectionOf` takes a view in place of a CRS, and `pixelsOf` gives one function for both coordinates.

- Updated dependencies [74ab684]
- Updated dependencies [7c6c624]
- Updated dependencies [f31a52a]
- Updated dependencies [be4bffe]
- Updated dependencies [47de4f6]
- Updated dependencies [23f98d8]
- Updated dependencies [15d03e9]
  - @map-worker/toolkit@0.18.0
  - @map-worker/core@0.18.0

## 0.17.0

### Patch Changes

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

### Minor Changes

- 6f5db05: The first version of `@map-worker/gpx`: a layer plugin that reads GPX files in the worker, also hundreds of them, and draws their tracks, routes and waypoints. It says how long and how high each track is, for clicks, rules and WFS, and gives the values along a track for a chart, such as its elevation and heart rate.

### Patch Changes

- Updated dependencies [0b6aaf0]
  - @map-worker/features@0.15.0
  - @map-worker/core@0.15.0
