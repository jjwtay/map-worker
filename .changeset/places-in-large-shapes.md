---
"@map-worker/toolkit": patch
"@map-worker/avwx": patch
"@map-worker/cap-alerts": patch
"@map-worker/aixm": patch
---

The place for the text of an area with many positions is found about ten times faster, and is the same as before. An area whose outline has more than about 125,000 positions gets its text too. Before, `labelPlace` failed for it with a `RangeError`.
