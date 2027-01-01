# Plan: all projections

Agreed on December 30, 2026, with the [decisions](#decisions) and the [order](#order) below. [PLAN.md](PLAN.md) has what comes after this, and [the design of the toolkit](packages/toolkit/DESIGN.md#projections) what is there already.

## Goal

Every layer plugin draws its layers in every projection that proj4js has, and what is at a click is right too. The projections come through `@mapez/mapi-proj4`, and never from proj4js itself.

```ts
const projections = "/projections.js";
const storms = await worker.use(kml({ projections, url: "/kml.js", layers }));
const countries = await worker.use(
  shapefile({ projections, url: "/shapefile.js", layers: others }),
);
```

```ts
// projections.ts, a module of the application, and the only place that lists them
import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/toolkit";

const DEFINITIONS: Readonly<Record<string, string>> = {
  // What mapi-proj4 does not know itself.
  "EPSG:2056": "+proj=somerc +lat_0=46.9524055555556 +lon_0=7.43958333333333 +x_0=2600000 …",
};
export const crs = ["EPSG:3395", "EPSG:5041", "EPSG:5042", ...Object.keys(DEFINITIONS)];
const projections: Projections = (definition) =>
  new Proj4Projection(DEFINITIONS[definition] ?? definition);
export default projections;
```

An application that changes its projection while it runs reads the capabilities, as those of any other server, and keeps the layers that have the new one. The plugins load nothing again for that, since each request names its system.

`EPSG:3857` and `EPSG:4326` stay built in. Maps in them look as before, except where [the decisions](#decisions) say so.

## Which systems

The first release is tested with these. All others that proj4js can draw work too, with a line in the module:

| System                                    | What it is                                     | Definition      | Tile grid            |
| ----------------------------------------- | ---------------------------------------------- | --------------- | -------------------- |
| `EPSG:3857`, `EPSG:900913`, `EPSG:102100` | Web mercator, and its older names              | Built in        | There                |
| `EPSG:4326`, `CRS:84`                     | Degrees. Boxes have the longitude first        | Built in        | Of OGC               |
| `EPSG:3395`                               | Mercator                                       | In `mapi-proj4` | Of OGC               |
| `EPSG:3832`                               | Mercator with the Pacific in the middle        | In `mapi-proj4` | None                 |
| `EPSG:5041`, `EPSG:5042`                  | The poles                                      | In proj4js      | Of OGC               |
| `EPSG:32661`, `EPSG:32761`                | The same maps, with other axes in OGC services | In `mapi-proj4` | None                 |
| `EPSG:3413`, `EPSG:3031`                  | The poles, as NASA has them                    | In `mapi-proj4` | There, those of NASA |
| `EPSG:3995`                               | The Arctic, as EUMETSAT has it                 | In `mapi-proj4` | None                 |
| `EPSG:32601` to `EPSG:32660`              | UTM in the north, in and around each zone      | In proj4js      | Of OGC               |
| `EPSG:32701` to `EPSG:32760`              | UTM in the south                               | In proj4js      | None                 |
| `EPSG:5070`                               | The USA                                        | In `mapi-proj4` | None                 |
| `EPSG:3978`, `EPSG:3035`                  | Canada and Europe                              | In `mapi-proj4` | Of OGC               |

## What was tried

All seven layer plugins drew 17 more maps, with nothing changed but the list of systems: two other Mercator maps, both poles, conic and transverse ones, half of the earth as from space, and whole worlds. No plugin failed, and most of it was right. This was not:

| What is wrong                                                                               | Where                                        |
| ------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Wind barbs** point as if north were up, so they show another wind. So do other directions | All maps where north is not up               |
| **Images on the ground in KML** are drawn as upright rectangles, far from their place       | All but Mercator maps and `EPSG:4326`        |
| **An area with four corners** has straight sides, and lies beside one with many positions   | The same                                     |
| **A line from the pole to the coast** where files cut Russia and Antarctica at 180°         | Maps of the poles                            |
| **Nothing is drawn past 180°**                                                              | `EPSG:3832` for the Pacific, and `EPSG:3857` |
| **Shapes are torn** or cover all of the map                                                 | At the edge of what a projection can show    |

- **Time:** the 258 countries of Natural Earth at 1:10 million took 48 ms in `EPSG:3857`, 72 at the north pole, 45 to 68 on maps of Europe and Canada, and 221 for half of the earth from space. Each is the best of three images of 512 by 512 pixels in Chromium.
- **proj4js knows only 128 codes by itself:** UTM, `EPSG:5041`, `EPSG:5042`, web mercator, `EPSG:4326` and `EPSG:4269`. All others need a definition, also `EPSG:3395`.
- **The definitions of [epsg.io](https://epsg.io) work as they are,** in 30 of 32 systems. The other two, such as that of Britain, need the file of a grid.
- **Many projections are only right in a part of the world.** It was tried where proj4js finds back what it has projected, in steps of 3 degrees:

| Up to how far from the middle of the map | Projections                                                                                 |
| ---------------------------------------- | ------------------------------------------------------------------------------------------- |
| Everywhere                               | `laea`, `stere`, `sterea`, `aeqd`, `lcc`, `aea`, `eqdc`, `bonne`, `qsc`, `ob_tran`, `vandg` |
| 50 to 90 degrees                         | `gnom`, `ortho`, `geos`, `utm`, `col_urban`, `tpers`, `poly`                                |
| 20 to 45 degrees                         | `omerc`, `somerc`, `cass`, `tmerc +approx`                                                  |
| 5 to 15 degrees                          | `labrd`, `krovak`, `nzmg`                                                                   |

## What is built

**In the toolkit,** for all plugins:

- **The option `projections`,** whose module lists the systems. Each layer has all of them, and so do the capabilities of WMS and WMTS. A system that the module does not know is an error when the plugin starts, with its name.
- **Lines that bend.** A long line gets positions in between, only as many as can be seen, and none on maps where it stays straight.
- **Which way north is** at a place on the map. The wind barbs of `avwx`, the holdings and localizers of `aixm` and the icons with a heading in `kml` turn by it. Texts stay upright.
- **The outline at 180°,** which is left out where a file only cut a shape there. The inside is still filled.
- **What is past 180°.** The stores are asked for the other side as well, and it is drawn a world further.
- **Outdated images by system.** A change says where it is in each system that was drawn, so only the images there are drawn again.

**In `kml`,** images on the ground are drawn pixel by pixel, each from where it belongs.

**In MapEZ,** where others can use it too:

- **`@mapez/geometry`,** without dependencies: the short way over 180°, areas around a pole, and cutting shapes at a meridian or a circle. `avwx-ts` and `cap-alerts-ts` have the same code twice today, and `mapi-proj4` and the toolkit have some of it as well.
- **The edge of each projection** in `mapi-proj4`: the meridian where the map is cut, or a circle around its middle, from the table above.
- **The definitions** of [the systems above](#which-systems) that proj4js does not have. Built, in `mapi-proj4` 0.2.0.
- **How many meters a unit has.** Many systems of the USA are in feet, and the scale of a map is wrong by a factor of 3.3 without it. Built, in the same version.

**In `wmts-ts`:** the tile grids of OGC for these systems, since WMTS needs one for each. Built, in `@wmts-ts/grid` 0.5.0. WMS needs none.

## Decisions

1. **How an application names the systems.** In one module, for all plugins, as [above](#goal). A new one is one more line there. The core stays without projections. The module is the one that `shapefile` has already for its files. The systems are known when the application starts.
2. **What a line between two positions is.** Straight in degrees, as GeoJSON defines it, so an edge along a parallel follows it and is a curve on a map of the pole. An area then covers the same places on every map. `EPSG:3857` stays as it is. Straight on the map would cover other places on each, and the shortest way over the earth is wrong for borders along a parallel.
3. **Shapes at the edge of a projection.** They are cut there, with `@mapez/geometry`, which is the first dependency of the toolkit. The same code is in four places today, and twice it is the same file. The first release does not wait for it, since the edge is seldom seen before a map shows most of the earth.
4. **Past 180° in `EPSG:3857` and `EPSG:4326`.** They get it too, with the same code. One image over the Pacific then has both sides, where one is empty today. Tiles of Leaflet never reach past 180°, so they stay as they are.
5. **The outline at 180°.** It is left out on all maps where the same shape goes on at the other side, since a file only cut it there. Leaflet repeats the world, so the line goes through Russia in `EPSG:3857` too. The edge along a pole is left out as well, as below Antarctica in `EPSG:4326`. A border that ends at 180° stays. Files can have the cut a tiny bit beside it: Natural Earth has -179.99999999999991.
6. **The first release.** 0.19.0 has all of [the systems above](#which-systems), after the third step. What is cut at the edge of a projection can come in 0.20.0.

## Order

1. **The option, other Mercator maps, and what is past 180°.** Built: [the guide](docs/guide/projections.md) has how it is used, and [the design of the toolkit](packages/toolkit/DESIGN.md#past-180-degrees) why it is so.
2. **Maps where north is not up:** lines that bend, the outline at 180°, and directions. Built: [the design of the toolkit](packages/toolkit/DESIGN.md#projections) has why it is so.
3. **Images on the ground in `kml`,** and outdated images by system. Built: [the design of `kml`](packages/kml/DESIGN.md#images-on-the-ground) and [that of the core](packages/core/DESIGN.md) have why it is so.
4. **In the other repositories,** at the same time as the steps before, in sessions there. [The definitions and the units](https://github.com/jjwtay/MapEZ/issues/36) of `mapi-proj4` and [the tile grids](https://github.com/jjwtay/wmts-ts/issues/15) of `wmts-ts` are there, and used here. [`@mapez/geometry` and the edges](https://github.com/jjwtay/MapEZ/issues/37) can come after it.
5. **Cutting at the edge,** which finishes all the others. Built: [the design of the toolkit](packages/toolkit/DESIGN.md#the-edge-of-a-map) has why it is so.
6. **A demo with several maps,** such as the poles, with `@mapez/leaflet-proj4`. The guide, and a `DESIGN.md` in place of this plan.

## Tests

- **Every projection of proj4js** in the 40 definitions that the toolkit is tested with: each position of a shape is where `mapi-proj4` puts it, and nothing is drawn beyond the edge.
- **A direction** is right when the wind barb points to where a place in that direction is.
- **Each plugin** in one map of a pole and one conic map, in Chromium, Firefox and WebKit, with clicks.
- **The 610 images, clicks and legends of 0.17.0** stay the same, but for what is past 180° and the outline there.
- **Time:** the countries in each kind of map, against `EPSG:3857`.

## Later: adding a system while it runs

An application could ask a server such as epsg.io for a definition, and add it to a worker that has its plugins already. That is not built now, but nothing should stand in its way:

- **A definition is a text,** so it can be sent to the worker. The function of the module takes any definition already.
- **One message can reach all plugins,** as that about the camera does. A plugin can already say that its layers have changed, and the events of WMS and WMTS about the capabilities follow from that.
- **So the systems are kept as a list that can grow,** and not as a constant, and the edge of a projection is found from its definition, and not from its code.
- **WMTS would also need a grid** for the new system, which can be made from the area where it is used.

## Left out

- **Data that is not in WGS 84.** Files are converted when they are read, as now, and only `shapefile` has other systems.
- **Heights,** which come with [the 3D globes](PLAN.md#3-3d-globes).
- **Faster projecting of many positions,** which is [an issue of MapEZ](https://github.com/jjwtay/MapEZ/issues/21) and stops nothing here.
