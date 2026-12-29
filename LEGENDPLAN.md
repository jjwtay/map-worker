# Plan: legends

Agreed on December 28, 2026, with the [decisions](#decided) at the end. [PLAN.md](PLAN.md) has GetLegendGraphic of WMS among what comes later. This is about how.

A legend says what the symbols and colors of a layer mean. Only the plugin that draws the layer knows that, so it has to come from there.

## For applications

The client of WMS gets one call, whose answer is an image or a list:

```ts
// One image with all of it, as a WMS server gives.
const { image } = await client.getLegendGraphic({ layer: "towns" });

// The parts, for a legend that the page makes itself.
const { entries } = await client.getLegendGraphic({ layer: "towns", output: "entries" });
for (const { title, image } of entries) {
  addRow(image, title); // 20 by 20 pixels, and "More than 5 million"
}
```

- **The list is the usual choice for a page.** The text is text of the page: it has its font, its size and its colors, also in dark mode, and screen readers can read it.
- **The image is for all else,** such as to print or to save. It is what WMS has, so it is what comes without `output`. With a `format`, such as `image/png`, it is a `Blob`, and otherwise an `ImageBitmap`, as for `getMap`. The images of the list are always an `ImageBitmap`.
- **`output` is not of WMS,** which knows no list. It is not a `format`, since that is how an image is written.
- **The other options are those of `@wms-ts/request`:** `layer`, `style`, `scale`, `width` and `height`.
- **`width` and `height` are the size of one symbol,** as other servers take them. They are 20 pixels each without them. `pixelRatio` makes the symbols sharp on screens with more pixels.
- **`scale` leaves out what is not drawn at that scale.** Without it, all is there.
- **A layer without a legend** gives an empty list, so a page can ask for all of its layers. For an image, it is the error `OperationNotSupported`, since that cannot be empty.
- **XYZ and WMTS do not get it at first.** An application that uses them can add WMS to the same worker for its legends, with the same plugins.

## For layer plugins

`LayerPlugin` gets one optional method:

```ts
interface LayerPlugin {
  /** What the symbols of a layer mean, in the order in which they are shown. */
  legend?(
    request: LegendRequest,
    signal: AbortSignal,
  ): readonly LegendEntry[] | Promise<readonly LegendEntry[]>;
}

interface LegendRequest {
  readonly layer: string;
  readonly style?: string;
  /** Without it, what is drawn at any scale. */
  readonly scaleDenominator?: number;
  /** The size of a symbol, in pixels of the image. */
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

interface LegendEntry {
  /** Without it, the symbol has no text. */
  readonly title?: string;
  readonly image: PluginImage;
}
```

**This differs from [the plan of the first worker](packages/core/PLAN.md#plugins),** where a plugin draws the whole legend as one image. Then each plugin would have to place text, and a page could not have it as text. A plugin that has a finished image gives it as the only entry, without a title: an image can have any size.

## For server plugins

`ServerHost` gets `legend(job, context)`, which gives the entries of one layer. It is not only for WMS, since WMTS has legends as well.

- **The core checks** the layer, the style and the sizes, and has the time limit and the errors of the other requests. It copies the images, so a plugin can keep its own.
- **The core does not put the entries together.** The server plugin of WMS makes the one image: the symbols below each other, with their titles beside them, in the font of the system. The background is transparent, unless there is a `bgcolor`, and `color` is that of the text.
- **Nothing is cached.** A legend is small, and is asked for once.
- **The capabilities do not say it.** A `LegendURL` belongs to a style and needs an address, and most layers here have neither.

## `features`

- **A layer without `rules`** has one entry: its style, with the title of the layer.
- **With `rules`,** each rule is an entry, in their order. A rule gets a `title`, which is new and optional. Without one, its symbol has no text: a filter is nothing to show to people.
- **Rules that look the same and have the same title are one entry,** such as one for near and one for far.
- **The symbol fits the features.** The store is asked for one feature that fits the rule: a point becomes a point, a line a short line, and a polygon a box. When there is none, the first feature of the layer decides, and without any it is a box. The plugin keeps the answer until the layer is edited.
- **It is drawn with the code of the map,** so it always looks the same. A point or a line that is larger than the symbol is cut off.

## `avwx`

Its layers have fixed meanings, so the entries are written down, and are the same whatever is loaded. The colors and symbols come from `@avwx-ts/symbols`, as on the map. The demo shows them.

- **SIGMETs and G-AIRMETs** have a box in the color of each hazard, with the short texts of the map in the title. Hazards with the same color are one entry. A freezing level is a line, and a SIGMET that begins later has a dotted edge.
- **PIREPs** have each strength of turbulence and of icing, and wind shear.
- **METARs** have the circle of the station plot: its color for the flight category, and its filling for the sky. The wind barb and the numbers are left out, since a symbol has no room for them.

## `kml`

It has no legend at first. Each placemark can have a style of its own, so a file can have hundreds, and none has a title. The tree of the file shows more.

## Left out

- **`rule` of GetLegendGraphic,** which asks for one rule by its name. A page can choose from the entries.
- **DescribeLayer.** It says which WFS or WCS has the data of a layer. In a worker, the application adds the layers itself and knows that. It is no longer on the list of what is still to come.
- **A legend of only what is on the screen.** Some servers have that. It needs a box in the request, which can be added later.
- **An event when a legend changes.** Those of `features` and `avwx` do not change on their own, but for the first feature of an empty layer.

## Order

Each step is a pull request, with tests first:

1. **The core and WMS:** `legend` of plugins and of the host, and `getLegendGraphic`, with a plugin for tests.
2. **`features`,** with the `title` of rules.
3. **`avwx`,** and its demo. Then the release.

## Decided

1. **Plugins give entries, and applications choose** between them and one image, with `output`. An image from each plugin, as the first plan had it, would be less for the core, but the page could not use its own text.
2. **No DescribeLayer.**
