---
"@map-worker/toolkit": minor
"@map-worker/aixm": minor
"@map-worker/avwx": minor
"@map-worker/cap-alerts": minor
"@map-worker/gpx": minor
"@map-worker/shapefile": patch
---

The layer plugins share more of their code, and it can be used for plugins of your own:

- **`LiveLayers`** of `@map-worker/toolkit/live` does what a plugin does with layers that load their data again and again. `drawReports` and `reportsAt` draw reports and find those at a pixel, and `refreshTime` checks how often to load.
- **`NamedLayers` and `mapLayer`** of `@map-worker/toolkit/drawing` find layers by their names, and describe them for the core.
- **`readableFeatures` and `fieldsOf`** of `@map-worker/toolkit/store` are for features that can only be read.

Two layers with the same name are the same error in all of these plugins: a `MapWorkerError` with the code `DuplicateLayer`, and the message that the core has for it. In `avwx` and `cap-alerts` it was a `TypeError`.
