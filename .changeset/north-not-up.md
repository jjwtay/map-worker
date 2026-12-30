---
"@map-worker/toolkit": minor
"@map-worker/features": minor
"@map-worker/kml": minor
"@map-worker/avwx": minor
"@map-worker/shapefile": minor
"@map-worker/cap-alerts": minor
"@map-worker/gpx": minor
"@map-worker/aixm": minor
---

Draw maps where north is not up as they should be, such as those of the poles. Lines follow the parallels there. Wind barbs, holdings, localizers and the icons in KML with a heading turn with north.

An area that a file cut at 180 degrees, such as Russia, has no outline there any more, and none along a pole. This is on all maps, also in web mercator.

For plugins of your own, `visibleShape` of `@map-worker/toolkit/drawing` takes the place of `visibleWkb`. It gives what `drawShapes` needs of a shape: use `{ id, rule, ...seen }` in place of `{ id, rule, wkb }`. `pixelsAlong` and `northOf` are new, and `symbol` of a `SymbolReport` is called with where north is.
