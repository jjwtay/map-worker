---
"@map-worker/kml": minor
"@map-worker/shapefile": minor
"@map-worker/gpx": minor
"@map-worker/aixm": minor
"@map-worker/toolkit": minor
---

The layer plugins that load files have the same API now. **This changes `kml` and `shapefile`:**

- **`kml` has layers with a file each,** as `shapefile`: `kml({ layers })` in place of `files`, and `layer` in place of `file` in all requests and events. The type `KmlFile` is `KmlLayer`.
- **The request `load` takes a list** in `kml` and `shapefile` too: `{ type: "load", layers: [layer] }`. All of it is added, or nothing.
- **The status has one type,** `FileStatus`, which each of these packages exports. It counts the `features` in `kml` as well, and in `shapefile` in place of `shapes`. One that failed says how many features stay on the map.
- **`kml` has the option `maxBytes`,** for each file and for the KML in a KMZ, unpacked. It is 1.5 GB when it is not given, also for KML that is not in a KMZ, which had no limit.
- **Errors are the same in all of them:** `There is a file "a" already` and `There is no file "a"` have the code `PluginFailed` and, in `gpx`, the name of the layer. In `kml`, an unknown layer is `There is no layer "a"`, as elsewhere.
- **For plugins of your own,** `LayerFiles`, `checkAddress` and `TooLarge` of `@map-worker/toolkit/loading` and `addAll` of `NamedLayers` are new.
