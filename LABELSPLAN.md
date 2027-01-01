# Plan: labels

Proposed on December 31, 2026. Decisions 1 to 4 are made, and the first two steps of the [order](#order) are built. The others are open, each with what is recommended. [PLAN.md](PLAN.md) has what comes after this, and [the design of the toolkit](packages/toolkit/DESIGN.md#symbols-and-texts) what is there already.

## Goal

**First, an application can place the texts of a map on its own.** It asks for images without them, and for the texts with all that is needed to place and draw them:

```ts
const view = { layers: ["sigmets", "airspaces"], crs, bbox, width, height };
const { image } = await client.getMap({ ...view, labels: false });
const { labels } = await client.getLabels(view);
```

```ts
labels[0];
// {
//   layer: "sigmets",
//   id: "…",                        // as in clicks and WFS
//   text: "SEV TURB\n250-390",
//   font: "600 11px Helvetica, Arial, sans-serif",
//   lineHeight: 13,
//   color: "#b45309",
//   halo: { color: "#ffffff", width: 3 },
//   size: { width: 62, height: 29 },
//   order: 0,                       // the lower goes first
//   spots: [{ at: [8.5, 47.3], x: 0, y: 0 }, …], // the best first
//   chosen: 0,                      // where the worker draws it, or nothing without room
// }
```

**Then, the layers of `features` and `shapefile` can have texts,** as part of their `style`, `rules` and `styles`:

```ts
{
  name: "countries",
  data: "/ne_50m_admin_0_countries.shp",
  style: { fill: "#cbe2b0", label: { field: "NAME", color: "#333333" } },
}
```

Without `labels: false` and without `label`, all maps look as before.

## What there is already

- **One way to place texts,** in the toolkit: collect them, find their places, draw. `MapLabel` has nearly all that `getLabels` gives.
- **Three plugins have texts:** `avwx` for its areas, `cap-alerts`, and `aixm`.
- **All texts of a layer are placed at once for each scale,** so that the images beside each other agree. That needs all of its features in memory.

## What was tried

**How images can agree when a file is only read in parts.** The texts were 7,342 cities of Natural Earth, and 60,000 made-up houses in half a degree. Each had four places around its point, and tiles had 256 pixels. All of them placed at once is what the others are compared with:

| Way                                       | Texts that are drawn | Do tiles always agree?                                                                               |
| ----------------------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------- |
| All at once                               | All that have room   | Yes, but all of the file is needed                                                                   |
| In fixed squares of 1024 pixels           | 96 to 99%            | Yes                                                                                                  |
| In fixed squares of 2048 pixels           | 98 to 99.5%          | Yes                                                                                                  |
| Each tile, with 256 pixels around it      | All                  | Not with every order: none of 6 tries differed, but 7,769 texts did when they went from west to east |
| Only what its neighbors allow, in 4 steps | 47 to 99%, or 3%     | Yes                                                                                                  |

- **Placing is cheap:** 60,000 texts take 40 ms at once in Node.js, for each scale.
- **The place for the text of a large shape is not.** For the 258 countries of Natural Earth at 1:10 million it takes 2.8 seconds, 0.5 of them for Russia. The code was made for warnings, which have few positions.
- **With a simpler outline it is ten times faster.** Without positions that are closer together than 1/200 of the size of the shape, it takes 0.29 seconds. No best place was outside of its country, and each had at least 94% of the room of the exact one.
- **What styles ask for:** of the 69 styles of GeoServer that `sld` was tried with, 16 have labels. 14 give a color, 10 a font, 7 of these bold, and 5 a light edge. 8 say on which side of a place the text goes, 3 follow a line, 2 are wrapped and 1 is turned. None has several fields in one text. 13 of the 16 miss nothing else in `sld`.

Not measured: how long a browser takes to measure the size of many texts, and reading the table of a large shapefile for them.

## Decisions

Recommended are those in bold. **1 to 4 are agreed and built,** and [the design of the core](packages/core/DESIGN.md#texts) has the reasons. 5 to 11 are open.

1. **Where a text can go.** `getLabels` gives **longitude and latitude, and how many pixels beside that.** So the places stay right while the map moves, and work on a globe such as Cesium. Pixels of the image would only be right for that one image.
2. **Who has `getLabels`.** **Only the client of WMS,** since the texts are for a view and not for a tile. A map with tiles adds its layers to WMS as well, in the same worker. `labels: false` is there for XYZ and WMTS too.
3. **What the core gets.** An addition to its API: `labels` in the options of an image and in what a plugin is asked to draw, and a method `labels` for plugins, as `legend` is one. A plugin without it has no texts. **Yes,** since the core makes the key for its cache, and no protocol reaches a plugin without it.
4. **What counts as a text.** **Only those that are placed.** What is a part of a symbol stays in the image, such as the numbers of a station and the letters in a symbol.
5. **What a `label` has at first.** **`field`, `color`, `size`, `isBold`, `halo` and `priority`.** With these, all 13 styles of GeoServer that only miss their labels get them. 7 look as they ask for, but for the side of a point, which is up to us as now. In the other 6, a text would have to follow a line, be turned or be wrapped.
6. **The text.** **One field, as it is written.** Several fields, fixed text and formats for numbers can come later in the same property.
7. **Which goes first.** **`priority` names a field with a number, such as the population,** and the larger one goes first. Without it, areas with less room go first, as now, since they have the fewest places. What is equal goes by the `id`.
8. **How images agree.** **In fixed squares of 1024 pixels,** for both plugins. A text has to fit into the square that it begins in, so 1 to 4% are left out. An image needs the features of each square that it touches: of one for a tile, and of up to six for a screen of 1500 by 900 pixels. Weather, alerts and aeronautical data stay as they are, since all of them is in memory.
9. **What a change makes outdated.** A text that moves can move others in its square. So an edit in `features` has to drop the images of that square, which is larger on a map that is further away. **`invalidate` of the core gets a margin in pixels for that,** which is a second addition to its API. Without it, one edit would drop nearly all images of a layer.
10. **Clicks on a text.** **Not at first.** A click finds the feature below the pixel, as now.
11. **Which plugins get `label`.** **`features` and `shapefile`,** and `sld` turns the labels of its styles into it. Names in `kml` and `gpx` come later: KML has a style of its own for them, and maps that are there would look different.

## Order

1. **Built: images without texts,** with `labels: false` in the core, the protocols, and the three plugins that have texts.
2. **Built: `getLabels`,** in the same places. Applications with their own way to place texts need nothing more, so this can be released.
3. **Places in large shapes,** with a simpler outline.
4. **`label` in `features`,** with the squares and the margin of `invalidate`.
5. **`label` in `shapefile`,** which also has to read the table for it.
6. **`sld`,** a guide, and a demo with names on the map. What was decided goes into the `DESIGN.md` files, and this plan is deleted.

## Tests

- **Images beside each other** have the same texts, each whole, for boxes that are no tiles too.
- **An image without texts, and the texts drawn at `chosen`,** together look as the image with them. This shows that `getLabels` has all that is needed.
- **The 610 images, clicks and legends** of the reference stay the same.
- **On maps where north is not up, and at the edge of a map,** texts are upright, and there is none beyond the edge.
- **Time:** the countries and the 7,342 cities with names, against the same without them.

## Left out

- **Texts that follow a line,** are turned, or are wrapped.
- **Places that consider other layers.** Each layer places its own texts. An application that wants more has `getLabels` for it.
- **Texts in 3D,** which come with [the globes](PLAN.md#3-3d-globes). `getLabels` should then fit for them.
