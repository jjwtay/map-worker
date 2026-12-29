---
"@map-worker/toolkit": minor
"@map-worker/features": minor
---

What layer plugins have in common is now in a package of its own, `@map-worker/toolkit`: drawing, stores for features, and data that is loaded again. It was in `@map-worker/features`, so an import from `@map-worker/features/drawing`, `/store` or `/live` is now one from `@map-worker/toolkit/drawing`, `/store` or `/live`.

- **`SavedStore`** of `@map-worker/toolkit/store` is new: a store that saves every edit in the browser, for plugins of your own. `deleteSavedStore` deletes what it saved.
- **The types for styles,** such as `FeatureStyle` and `FeatureRule`, are in `@map-worker/toolkit`. `@map-worker/features` still has them too.
