---
"@map-worker/core": minor
"@map-worker/toolkit": minor
"@map-worker/features": minor
"@map-worker/gpx": minor
"@map-worker/kml": minor
---

Draw only what a change affects again in every coordinate system. Before, a change made all images outdated that were not in `EPSG:3857`.

`host.invalidate` takes `areas`, a list with a `crs` and a `bbox` for each system. The event `outdated` of `features`, `gpx` and `kml` has this list now, in place of `crs` and `bbox`. A page that reads those has to take the box of its system from `areas`. One that does not know the list asks for the whole layer again, which is more than needed but never wrong.

For plugins of your own, `OutdatedAreas.of` of `@map-worker/toolkit/drawing` gives `{ areas }` and no list of boxes: use `invalidate({ layer, ...areas.of(box, reach) })`. A change is one call, also past 180 degrees.
