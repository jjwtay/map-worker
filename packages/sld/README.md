# @map-worker/sld

Map styles in SLD (Styled Layer Descriptor), for the layers of [`@map-worker/features`](https://github.com/jjwtay/map-worker/tree/main/packages/features) and [`@map-worker/shapefile`](https://github.com/jjwtay/map-worker/tree/main/packages/shapefile). SLD is the format of OGC for the colors and rules of a map, which GeoServer, QGIS and others can write.

```sh
npm install @map-worker/core @map-worker/shapefile @map-worker/sld @map-worker/wms
```

[The demo with shapefiles](https://jjwtay.github.io/map-worker/demo/shapefile/) colors the countries of the world with your own files, or with an example.

It is one function, for the page. It turns a document into [the `styles` of a layer](https://jjwtay.github.io/map-worker/packages/features#styles):

```ts
import { stylesOf } from "@map-worker/sld";

const response = await fetch("/population.sld");
const { styles, reports } = stylesOf(await response.text());
// styles: [{ name: "population", title: "By population", rules: [...] }]
// reports: ['Style "population", rule 2 ("Large"): its labels are left out']
```

Give them to a layer when you add it, or to one that is on the map already:

```ts
import { MapWorker } from "@map-worker/core";
import { shapefile } from "@map-worker/shapefile";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const shapes = await worker.use(
  shapefile({
    url: "/shapefile.js",
    layers: [{ name: "countries", data: "/countries.shp" }],
  }),
);
const client = await worker.addProtocol(wms());
await client.addLayers(shapes);

await shapes.request({ type: "styles", layer: "countries", styles });
const { image } = await client.getMap({ ...map, layers: ["countries"], styles: ["population"] });
```

- **Versions 1.0.0 and 1.1.0** are read, with [`sld-ts`](https://github.com/jjwtay/sld-ts), also with what GeoServer adds.
- **The layer refuses styles that do not fit it,** such as with a field that it does not have, and keeps those that it had. The names of the fields have to be written as in the data.
- **It fails** when the text is not XML, or not SLD.

## Several styles

A document can have styles for several layers. `layer` is the name in the document, of which only the styles are wanted:

```ts
const { styles } = stylesOf(xml, { layer: "topp:states" });
```

A style without a name has that of its layer. When two have the same, the second one gets a number, as `population 2`.

## What is drawn

What a layer can draw: **one filling and one line for areas and lines, and circles for points**, with their colors, transparency, width and size, by rules with filters and scales.

**All else is left out, or drawn in a simpler way, and `reports` says so,** in English and for people. It is empty when all is as in the document. Show it to who chose the file, or the map can be wrong without anybody seeing it.

| In the document                                             | On the map                                       |
| ----------------------------------------------------------- | ------------------------------------------------ |
| Labels                                                      | Left out, [for now][labels]                      |
| Dashes, and symbols along a line                            | A solid line                                     |
| Patterns in areas                                           | A plain color                                    |
| Squares, stars and other symbols, and images                | Circles                                          |
| Several lines over each other, such as a road with a border | The upper one                                    |
| Sizes in meters on the ground                               | A line of 1 pixel, and circles of 6              |
| Colors and sizes that are calculated for each feature       | The value of the standard, such as gray or black |
| Colors for images (rasters)                                 | Left out                                         |

[labels]: https://github.com/jjwtay/map-worker/issues/87

## Rules

In SLD, all rules that fit a feature draw it, one over the other. A layer uses only the first that fits. So the rules are changed to look the same:

- **Rules that can fit the same feature are turned around,** so that the one that would be on top comes first. That one alone is drawn, which `reports` says. Rules of which only one can fit stay in their order, also in a legend.
- **A rule for all features beside others becomes a part of each,** such as a border for areas that others color.
- **`ElseFilter`** becomes the last rule.

## Filters

Comparisons with a value work, with `Between`, `Like` and `Null`, and with `And`, `Or` and `Not`. **When a filter has something else, its rule is left out as a whole,** since it would color the wrong features otherwise, and so is the `ElseFilter` that depends on it. These are:

- Functions and calculations, and comparisons of two fields.
- Places, such as with `BBOX`.
- The ids of features.
- Text without regard to case (`matchCase="false"`).
- `Like` with a `%` or `_` in the text, which mean any text and any letter here.

Values are compared as what the field is: as numbers in one with numbers, and as text in one with text.
