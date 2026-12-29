---
"@map-worker/shapefile": minor
---

New package: a layer plugin that shows shapefiles. It reads them in the worker, large ones on a server only in the parts that the map needs, with other files for other scales. It draws them by rules, and finds records for clicks and for WFS. Other coordinate systems work with a module of yours, such as with `proj4`.
