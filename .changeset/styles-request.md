---
"@map-worker/features": minor
"@map-worker/shapefile": minor
---

The request `styles` replaces the styles of a layer that is on the map, without loading it again: `plugin.request({ type: "styles", layer, styles })`. With a mistake it is refused, and the layer keeps the styles that it had. Filters also take the value for a field with numbers or booleans as text, such as `"7"`.
