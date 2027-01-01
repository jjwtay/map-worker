# Coordinate systems

All layer plugins of map-worker draw in web mercator and in degrees:

| System                                    | What it is                                                   |
| ----------------------------------------- | ------------------------------------------------------------ |
| `EPSG:3857`, `EPSG:900913`, `EPSG:102100` | Web mercator, and its older names                            |
| `EPSG:4326`, `CRS:84`                     | Degrees. Boxes have the longitude first in both, as `[x, y]` |

For other maps, such as those of the poles, a module of yours gives them the projections of
[proj4](https://github.com/proj4js/proj4js), through `@mapez/mapi-proj4`:

```sh
npm install @mapez/mapi-proj4
```

## Name the systems

The module lists the systems, and gives the projection of each:

```ts [src/projections.ts]
import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/toolkit";

/** Those that need a definition, such as Switzerland. */
const DEFINITIONS: Readonly<Record<string, string>> = {
  "EPSG:2056":
    "+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +k_0=1 +x_0=2600000 +y_0=1200000 +ellps=bessel +towgs84=674.374,15.056,405.346,0,0,0,0 +units=m +no_defs",
};

/** The systems that the layers can be drawn in, beside web mercator and degrees. */
export const crs = ["EPSG:3395", "EPSG:5041", "EPSG:5042", ...Object.keys(DEFINITIONS)];

const projections: Projections = (definition) =>
  new Proj4Projection(DEFINITIONS[definition] ?? definition);

export default projections;
```

- **These work with their code alone:**

  | System                                                     | What it is                                       |
  | ---------------------------------------------------------- | ------------------------------------------------ |
  | `EPSG:3395`, `EPSG:3832`                                   | Mercator, and one with the Pacific in the middle |
  | `EPSG:5041`, `EPSG:5042`                                   | The poles                                        |
  | `EPSG:32661`, `EPSG:32761`                                 | The same, with the other order of axes in EPSG   |
  | `EPSG:3413`, `EPSG:3031`, `EPSG:3995`                      | The poles, as in the maps of NASA and EUMETSAT   |
  | `EPSG:32601` to `EPSG:32660`, `EPSG:32701` to `EPSG:32760` | UTM in the north and in the south                |
  | `EPSG:5070`, `EPSG:3978`, `EPSG:3035`                      | The USA, Canada and Europe                       |

- **All others need a definition,** such as those of [epsg.io](https://epsg.io) for proj4. A unit in it
  that is not a meter, such as feet, is right in the scale of the map too.
- **A system that the function does not know** is an error with its name when the plugin starts.
- **`Projections` is also a type of each plugin,** such as `@map-worker/kml`, so you do not have to
  install the toolkit.

The worker loads this module by its URL, so it has to be a file of its own, as the plugins are. With
the configuration of [Getting started](/guide/getting-started#ask-for-a-tile), it is one more `input`
that keeps its name.

## Give them to the plugins

One module is enough for all plugins:

```ts
const projections = import.meta.env.DEV
  ? "/src/projections.ts"
  : `${import.meta.env.BASE_URL}projections.js`;

const rides = await worker.use(gpx({ url: gpxUrl, projections, layers: [{ name: "rides" }] }));
const storms = await worker.use(
  kml({ url: kmlUrl, projections, layers: [{ name: "storms", data: "/storms.kml" }] }),
);
```

[`shapefile`](/packages/shapefile#where-the-shapes-are) also asks the function for the systems of its
files, with the text of the `.prj`.

## Change the map while it runs

Each request names its system, so nothing is loaded again when the map gets another one. The
capabilities say which layers have it, as those of any server do:

```ts
const client = await worker.addProtocol(wms());
await client.addLayers(rides);
await client.addLayers(storms);

const { Capability } = await client.getCapabilities();
const layers = (Capability.Layer?.Layer ?? []).flatMap(({ Name, CRS = [] }) =>
  Name !== undefined && CRS.includes("EPSG:5041") ? [Name] : [],
);

const { image } = await client.getMap({
  layers,
  crs: "EPSG:5041",
  // 3,000 kilometers around the north pole, which is at 2,000,000 in both directions.
  bbox: [-1_000_000, -1_000_000, 5_000_000, 5_000_000],
  width: 512,
  height: 512,
});
```

When something changes, such as after an edit, `areas` of the event `outdated` has the boxes in each
system that was drawn. A map takes [those of the system that it shows](/guide/getting-started#in-a-map).

A plugin of your own has its systems in `crs` of each layer. [`MapSystems`](/packages/toolkit#other-coordinate-systems)
of the toolkit does that with a module such as this one.

## Tiles

[WMTS](/packages/wmts#grids) needs a grid for each system. A layer is in those whose system it has:

```ts
import {
  tileGrid,
  upsArcticWgs84Quad,
  webMercatorQuad,
  worldMercatorWgs84Quad,
} from "@wmts-ts/grid";

const swiss = tileGrid({
  id: "Swiss",
  crs: "EPSG:2056",
  bounds: [2_420_000, 1_030_000, 2_900_000, 1_350_000],
  tileSize: [256, 256],
  levels: 12,
});

const tiles = await worker.addProtocol(wmts());
await tiles.addLayers(rides, {
  grids: [webMercatorQuad, worldMercatorWgs84Quad, upsArcticWgs84Quad, swiss],
});
```

[`@wmts-ts/grid`](https://jjwtay.github.io/wmts-ts/packages/grid) has those of OGC for degrees, Mercator, the
poles, UTM in the north, Europe and Canada. For all others, `tileGrid` makes one.

## What to know

- **Mercator maps and degrees go on past 180 degrees.** A box over the Pacific, such as from 170 to 190
  degrees, has both sides of it. What crosses 180 degrees there is drawn once.
- **Lines are straight in degrees** between two positions, as in GeoJSON. One along a parallel follows it,
  so it is a curve on a map of a pole, and an area covers the same places on every map.
- **An area that a file cut at 180 degrees** has no outline there, such as Russia in many files, and none
  along a pole. The inside is filled.
- **What shows a direction turns with north:** wind barbs, holdings, localizers, and the icons in KML that
  have a heading. Texts and all other symbols stay upright.
- **Images on the ground in KML** are bent to where they belong on every map.
- **Most projections are only right in a part of the world.** UTM is for one zone and what is
  around it, and a map of the earth from space shows half of it. Lines and areas are cut where such a
  map ends, without an outline there, and nothing is drawn or found beyond it. `edge` of a
  `Proj4Projection` says where that is: at a meridian, or at a circle around the middle.
- **A map of all of the earth with moved poles,** `+proj=ob_tran`, shows only about half of it, since
  it is torn along a line that is no meridian and no circle. Maps of a region are not affected.
- **For a projection of your own,** give it an `edge` too if it has one. Without it, nothing is cut.
