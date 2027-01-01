---
"@map-worker/core": minor
"@map-worker/wms": minor
"@map-worker/xyz": minor
"@map-worker/wmts": minor
"@map-worker/view": minor
"@map-worker/toolkit": minor
"@map-worker/avwx": minor
"@map-worker/cap-alerts": minor
"@map-worker/aixm": minor
---

An application can place the texts of a map on its own. `labels: false` draws an image without them, in every protocol, and `getLabels` of the WMS client gives them as data: with their font, colors and size, the places where they can go, and the one that an image has. This works for the texts of `avwx`, `cap-alerts` and `aixm`. Without `labels: false`, all maps look as before.

For plugins of your own, `LayerPlugin` has the optional method `labels`, and `render` gets `labels: false`. In `@map-worker/toolkit/drawing`, `labelsIn` and `labelsInWorlds` give the texts that `placeLabels` has placed, and `drawLabels` and `areaPainter` leave them out. `LiveLayers` has `labels` too. For protocols of your own, there is `host.labels`.
