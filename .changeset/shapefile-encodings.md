---
"@map-worker/shapefile": minor
---

Shapefiles with Cyrillic or Greek text are read right when nothing in them says which encoding it has. Before, `Москва` was `Ìîñêâà`, and the names of fields were wrong too. When you name such a field in a rule or a filter, use its right name now: `ГОРОД`, and no longer `ÃÎÐÎÄ`. The option `encoding` still goes first.

It needs the packages of shapefile-ts in version 0.10.0. If you use them yourself, update them too.
