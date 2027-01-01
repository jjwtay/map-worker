---
"@map-worker/toolkit": minor
"@map-worker/features": minor
"@map-worker/shapefile": minor
"@map-worker/kml": minor
"@map-worker/gpx": minor
"@map-worker/avwx": minor
"@map-worker/cap-alerts": minor
"@map-worker/aixm": minor
---

Cut lines and areas where a map ends, such as at the horizon of the earth from space, or far away from the zone of a UTM map. Before, they were torn there, or covered all of the map. Nothing is drawn or found beyond the edge any more.

The projections of `@mapez/mapi-proj4` 0.4.0 say where their map ends, so there is nothing to change. A projection of your own can have an `edge` too. Shapes with many positions, such as the borders of all countries, are also drawn in less than half of the time on a map of half of the earth.

A map of all of the earth with moved poles, `+proj=ob_tran`, shows only about half of it now.

For plugins of your own, `partsAlong` of `@map-worker/toolkit/drawing` is new. It gives the parts of a line that are on the map, where `pixelsAlong` cuts nothing. `@map-worker/toolkit` needs `@mapez/geometry` now, which is installed with it.
