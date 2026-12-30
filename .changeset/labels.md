---
"@map-worker/toolkit": minor
"@map-worker/aixm": patch
---

All texts of the maps are placed in one way, which is new in `@map-worker/toolkit/drawing` and can be used for plugins of your own:

- **`areaLabel` and `symbolLabel`** collect the texts, **`placeLabels`** finds a place for each, so that none covers another text or a symbol, and **`drawLabels`** draws them.
- **Many texts are placed sooner:** 3,000 texts of areas take 5 milliseconds in place of 16.

The maps look as before.
