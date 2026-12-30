# Design of `@map-worker/sld`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it.

- **A function on the page, and no plugin.** It gives the `styles` that layers have already, so it works with all of them, and only pages that use SLD load its 42 kB (with gzip).
- **What cannot be drawn is left out, with a report.** A style that only misses its labels is still useful, and the page says what to do with it.
- **A rule whose filter cannot be translated is left out as a whole.** Without its filter it would color the wrong features.
- **Only one rule is used for a feature here,** the first that fits. In SLD all that fit are drawn, the last on top. So rules that can fit the same feature are put in the opposite order, and the others keep theirs, which a legend has too.
- **A rule for all features becomes a part of the others,** such as a border for areas that others color. Otherwise only the border would be left.
- **Numbers are text in SLD.** Only the layer knows whether a field has numbers, so filters accept a number as text for such a field.

## What was measured

69 styles of GeoServer, its cookbook and the ones that it comes with, could all be read. 13 are for rasters. Of the other 56:

| What can be drawn                                       | Styles |
| ------------------------------------------------------- | ------ |
| All of it                                               | 23     |
| All but the labels                                      | 34     |
| Also with dashes, if there were any                     | 35     |
| Also with several drawings of a shape, such as a border | 41     |

- **No filter was spatial,** and no color was calculated from a property.
- **Compared with `drawFeature` of `sld-ts`,** 7,980 combinations of a made-up feature and a scale had the same colors, widths and sizes as what that has on top.
- **Not measured:** styles that [QGIS writes](https://github.com/jjwtay/map-worker/issues/94).

## Left out

- **[Labels](https://github.com/jjwtay/map-worker/issues/87), dashes, and drawing a feature several times.** They belong into the drawing of the toolkit, so that all layers get them.
- **`SLD_BODY` of WMS.** The cache of the core knows a style by its name.
