# Design of `@map-worker/features`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it. The stores, saving and the spatial conditions are those of the toolkit, and so is [their design](../toolkit/DESIGN.md#stores).

## What it is

A layer plugin that has vector data in memory, draws it, and lets the page query and edit it. The same features are drawn by WMS, XYZ and WMTS, and read and changed by WFS. After an edit, the map draws them again.

- **It knows no protocol, and WFS has no data.** So GeoJSON can be drawn without WFS, and other plugins can offer their features to WFS.
- **Data that belongs together is in one plugin,** as several layers. They have a style each, and are offered to protocols one by one.
- **Saving is off by default.** The `data` of a layer is only loaded when nothing was saved of it, so that it does not replace the edits.
- **Features are kept in degrees,** as GeoJSON has them.

## Rules

A style for all features at every zoom is not enough: a map of the world with 7,342 cities is covered by their dots. A rule has a filter, scales and what is different in its style.

- **The first rule that fits is used.** In SLD all that fit are drawn over each other. One is easier to read and faster, but a line with a border needs something else.
- **What no rule fits is not drawn,** and a click does not find it.
- **`null` fits no comparison,** as in a query.
- **Scales are those of OGC:** the size of a pixel of the page, with 0.28 mm for it, at the equator. `pixelRatio` does not change it, so a sharper screen gets the same features.
- **Limits have a tolerance** of a millionth. Rounding could otherwise give two tiles beside each other different rules.
- **An edit makes the area outdated for the largest reach of all rules,** since it can also change which rule fits.
- **WFS gives all features at every scale.** It is about the data, and rules are about how that looks.
- **Rules are not saved.** They belong to the code of the application.
- **`styles` are more ways to draw a layer,** each with a name, and a request replaces them all or not at all.

An image of 1024 by 1024 pixels with 100,000 polygons, without the cache, in milliseconds:

|                             | Chromium | Firefox |
| --------------------------- | -------- | ------- |
| Without rules               | 477      | 854     |
| Three rules with filters    | 478      | 839     |
| A rule that no polygon fits | 14       | 60      |

Spatial conditions in a rule cost about as much as the shapes that they find. With a rule for what `intersects` a circle, 12,708 of the polygons are drawn in 141 ms in Chromium and 243 in Firefox.

## Legends

- **An entry for each rule, with its `title`.** Without one its symbol has no text, since a filter is nothing to show to people.
- **Rules that look the same and have the same title are one entry,** such as one for near and one for far.
- **The symbol is a point, a line or a box,** as the first feature that fits the rule.
- **It is drawn with the code of the map,** so it always looks the same.

## Left out

- **Sizes and colors that are worked out of a property.** Several rules do for now.
- **Grouping points** that are close to each other.
- **Several tabs** on one saved store, and syncing with a server.
