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

Draw layers in other coordinate systems, such as those of the poles, with the option `projections` of every layer plugin. It is a module of yours that lists them, with the projections of `@mapez/mapi-proj4`. Layers can also be drawn in `CRS:84`, `EPSG:900913` and `EPSG:102100`.

Maps that repeat the world, such as web mercator, show what lies past 180 degrees, so that an image over the Pacific has both sides of it.
