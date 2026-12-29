---
"@map-worker/toolkit": minor
"@map-worker/aixm": minor
"@map-worker/avwx": minor
"@map-worker/cap-alerts": minor
"@map-worker/features": minor
"@map-worker/gpx": minor
"@map-worker/kml": minor
"@map-worker/shapefile": minor
---

All layer plugins load files in the same way now, with `@map-worker/toolkit/loading`, which is new and can be used for plugins of your own.

- **There is one type `Fetcher`,** in place of `AixmFetcher`, `AvwxFetcher`, `CapAlertsFetcher`, `GpxFetcher`, `KmlFetcher` and `ShapefileFetcher`. Each package exports it.
- **A `fetcher` gets every link,** also those of the website of the page, but for `data:` and `blob:`. It also gets the `cache` that the download should use.
- **A `proxy` is not used for the website of the page itself.**
- **`cap-alerts` loads links that are relative to the feed.** They failed before.
- **`kml` unpacks files that are compressed with gzip.**
- **For plugins of your own,** `pixelBox`, `union` and `overlaps` of `@map-worker/toolkit/drawing` and `foundFeatures` of `@map-worker/toolkit/store` are new.
