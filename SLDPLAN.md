# Plan: SLD

Agreed on December 29, 2026, with the [decisions](#decided) at the end. The [order](#order) says what is built. [PLAN.md](PLAN.md) has the design that this adds to.

## Goal

`@map-worker/sld`: map styles in Styled Layer Descriptor (SLD), the format of OGC that GeoServer, QGIS and others write, for the layers of `@map-worker/features` and `@map-worker/shapefile`. It is made of [`sld-ts`](https://github.com/jjwtay/sld-ts).

```ts
import { stylesOf } from "@map-worker/sld";

const { styles, reports } = stylesOf(await file.text());
// styles: [{ name: "population", title: "By population", rules: [...] }]
// reports: ["The labels of rule 2 are left out"]
```

- **It gives the `styles` that layers have already,** so a map asks for one by its name, and its legend and clicks work as they do.
- **What cannot be drawn is said,** and never left out silently.

## What was measured

On December 29, 2026, with `sld-ts` 0.1.0 and 69 styles of GeoServer: its cookbook and the ones that it comes with. 13 are for rasters, which map-worker does not have. All 69 could be read.

| Of the 56 for shapes                                         | Styles |
| ------------------------------------------------------------ | ------ |
| Drawn exactly with what there is                             | 23     |
| Also those that only miss their labels                       | 34     |
| Also those with dashes                                       | 35     |
| Also those that draw a shape several times, such as a border | 41     |

What they have that map-worker does not draw:

| What                                              | Styles |
| ------------------------------------------------- | ------ |
| Labels                                            | 16     |
| Several symbolizers in a rule                     | 5      |
| Marks other than circles, such as squares         | 4      |
| Patterns in areas                                 | 4      |
| Dashes                                            | 4      |
| A rule for all features beside others             | 3      |
| Several passes, such as the border of a road      | 3      |
| Symbols along a line                              | 3      |
| Images                                            | 2      |
| Lines beside the real one (`PerpendicularOffset`) | 2      |

- **The filters are all possible.** They compare properties, with `And` and `Or`. None is spatial.
- **No color depends on a calculation** with a property. SLD can have that, and `rules` cannot.
- **`sld-ts` has 37 kB with gzip,** with its parser of XML. Only pages that use SLD load it.

**Not measured:** styles that QGIS writes, and those of servers. `sld-ts` was tried with 72 of the latter.

## How it works

- **`sld-ts` is not changed.** `drawRules` of `@sld-ts/evaluate` says what each rule draws, and the filters are in the document that `@sld-ts/parser` gives.
- **A rule becomes a rule:** its title, its scales, its filter, and its fill, stroke, width and radius. Opacity goes into the color.
- **Only one rule is used for a feature here,** the first that fits. In SLD all that fit are drawn, the last on top. So rules that can fit the same feature are put in the opposite order, and only the upper one is drawn, with a report. Those that cannot keep their order, which a legend has too. `ElseFilter` becomes the last rule.
- **A rule for all features becomes a part of the others,** such as a border for areas that others color. Without that, only the border would be left.
- **It was compared with `sld-ts`:** with the 69 styles above, 7,980 combinations of a made-up feature and a scale had the same colors, widths and sizes as what `drawFeature` has on top.
- **Numbers are text in SLD.** `<Literal>7</Literal>` can be a number or a text, and only the layer knows what the field is. So the filters of `features` have to accept the text `"7"` for a field with numbers. Before, that was an error.

## Order

1. **`features` and `shapefile` (done):** filters accept a number or a boolean as text for a field of that type, and the request `styles` replaces the styles of a layer.
2. **`@map-worker/sld` (done)** with `stylesOf`, its tests and its documentation.
3. **The demo (done):** an `.sld` can be dropped on the shapefile demo, and is one more choice in the list of colors, with what was left out. Then the release.

What could come later: [labels](https://github.com/jjwtay/map-worker/issues/87), dashes, and drawing a feature several times, in the drawing of `features`. All layers would get them, not only those with SLD. `SLD_BODY` of WMS needs a change of the core, since its cache knows a style by its name.

## Decided

- **A function on the page translates a style.** It works for all layers with `styles`, without a change of their plugins, and only pages that use SLD load it.
- **What cannot be drawn is left out, with a report.** The page says what to do with it. A style that only misses its labels is still useful.
- **A rule whose filter cannot be translated is left out as a whole,** with a report. Without its filter it would color the wrong features.
- **Labels come later,** for all layers and not only for SLD: see [the issue](https://github.com/jjwtay/map-worker/issues/87).
- **A request replaces the styles of a loaded layer,** in `shapefile` and in `features`: `{ type: "styles", layer, styles }`. The shapes are not read again. With a mistake, such as a field that is not there, it is refused, and the layer keeps the styles that it had.
