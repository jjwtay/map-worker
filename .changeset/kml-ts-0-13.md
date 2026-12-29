---
"@map-worker/kml": patch
---

`@map-worker/kml` uses kml-ts 0.13 and xmlez 0.20. It reads files with a namespace that is almost right, such as `http://opengis.net/kml/2.2`. A KMZ keeps the styles of another KML file in it when that file has a value that is not right, which counts as one of the `problems` in the status.
