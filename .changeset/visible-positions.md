---
"@map-worker/features": minor
"@map-worker/shapefile": patch
---

`@map-worker/features/drawing` has `prepareShape` and `visibleWkb`, for layer plugins with large shapes: they give only what can be seen of a shape in an image, so that a track or a coast with many positions is drawn far sooner. They come from `@map-worker/shapefile`, which draws the same as before.

In `@map-worker/shapefile`, a shape is now also drawn when the box of its record in the file is wrong, in a file that is read as a whole. The heights and measures of shapes no longer stay in memory after reading.
