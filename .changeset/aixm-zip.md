---
"@map-worker/aixm": patch
"@map-worker/kml": patch
"@map-worker/toolkit": minor
---

A zip file gets a clear message in `@map-worker/aixm`.

- **`@map-worker/aixm` says that a zip has to be unpacked first.** Before, it read the zip as text, and the message was about something else, such as `maxDocumentSize`.
- **`isZip`** of `@map-worker/toolkit/loading` says whether a file is a zip, by its first bytes. `@map-worker/kml` uses it as well.
