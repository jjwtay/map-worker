---
"@map-worker/wms": patch
---

`@map-worker/wms` uses the types of wms-ts 0.19. An application that also has a newer `@wms-ts/parser` or `@wms-ts/request` no longer gets a second copy of the types, which differed: capabilities can have `GetStyles` since 0.18. No code has to change.
