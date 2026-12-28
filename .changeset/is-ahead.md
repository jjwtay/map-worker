---
"@map-worker/core": minor
"@map-worker/kml": minor
---

Layer plugins get `isAhead` in what `render` is given when nobody waits for the image yet. The KML plugin then loads the files that the map needs before those for the tiles around it.
