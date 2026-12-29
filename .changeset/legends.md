---
"@map-worker/core": minor
"@map-worker/wms": minor
---

Layers can have a legend: `getLegendGraphic` of WMS gives it as one image, or with `output: "entries"` as a list of symbols and titles. A layer plugin gives it with the method `legend`, and a server plugin asks for it with `host.legend`.
