---
"@map-worker/core": minor
"@map-worker/wms": patch
"@map-worker/xyz": patch
"@map-worker/wmts": patch
"@map-worker/view": patch
---

`@map-worker/core/protocol` has two checks for protocols of your own: `checkDrawOptions` for the `layers`, `styles`, `pixelRatio` and `bgcolor` of a map, and `checkInfoOptions` for the `queryLayers` and `featureCount` of a question about a pixel. WMS, XYZ, WMTS and the 3D views use them, and refuse the same as before.
