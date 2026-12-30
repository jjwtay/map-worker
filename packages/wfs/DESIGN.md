# Design of `@map-worker/wfs`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it.

- **Objects, and no XML.** Nothing leaves the browser, so requests and answers are typed objects, and features are as in GeoJSON. Real requests and GML would only be for existing WFS clients, which cannot reach a web worker: it has no URL.
- **It has no data and runs no filters.** It passes queries and edits on to the core, and the store of the layer plugin answers them. So every plugin that offers [features](../core/DESIGN.md#features) works, also one that can only be read.
- **`addLayers` refuses a plugin without features,** and says why.
- **There are limits from the start:** 1,000 features at a time unless a page asks for more, 10,000 at most, with paging and a choice of fields. Copying many features to the page blocks it.

## What was measured

How long the page is blocked by one answer, in a built application, with polygons of 9 points, in milliseconds:

| Features | Chromium | Firefox |
| -------- | -------- | ------- |
| 1,000    | 3        | 5       |
| 10,000   | 11       | 33      |
| 50,000   | 66       | 119     |

So geometries stay GeoJSON between the plugins and the page, and `maxCount` is 10,000.
