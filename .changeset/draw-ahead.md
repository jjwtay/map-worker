---
"@map-worker/xyz": minor
"@map-worker/wmts": minor
---

`xyz({ drawAhead: true })` and `wmts({ drawAhead: true })` draw the tiles around those that are asked for into the cache, while there is nothing else to do. They are there at once when the map is moved.
