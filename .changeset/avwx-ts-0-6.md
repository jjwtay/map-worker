---
"@map-worker/avwx": patch
---

Use avwx-ts 0.6 and xmlez 0.22. The Aviation Weather Center finds weather inside of other words, such as hail (`GR`) in `GRID29013KT`, which gave hail at the South Pole. Weather that is not in the text of a report is left out now, and counts as one of the `problems` in the status.
