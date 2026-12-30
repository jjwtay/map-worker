# Plan: all projections

Proposed on December 30, 2026. The [decisions](#decisions) are open and are discussed one by one. [PLAN.md](PLAN.md) has what comes after this, and [the design of the toolkit](packages/toolkit/DESIGN.md#projections) what is there already.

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
  "EPSG:3395": "+proj=merc +datum=WGS84 +units=m",
  "EPSG:5041": "EPSG:5041",
  "EPSG:5042": "EPSG:5042",
};
export const crs = Object.keys(DEFINITIONS);
const projections: Projections = (definition) =>
  new Proj4Projection(DEFINITIONS[definition] ?? definition);
export default projections;
```

An application that changes its projection while it runs reads the capabilities, as those of any other server, and keeps the layers that have the new one. The plugins load nothing again for that, since each request names its system.

`EPSG:3857` and `EPSG:4326` stay built in. Maps in them look as before, except where [the decisions](#decisions) say so.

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
- **proj4js knows only 128 codes by itself:** UTM, `EPSG:5041`, `EPSG:5042`, web mercator, `EPSG:4326` and `EPSG:4269`. An application has to give the definition of all others, also of `EPSG:3395`.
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
- **What is past 180°.** The stores are asked for the other side as well, and it is drawn a world further.
- **Outdated images by system.** A change makes all images in other systems than `EPSG:3857` outdated today. That is right, but draws far too much again.

**In `kml`,** images on the ground are drawn in small pieces, each where it belongs.

**In MapEZ,** where others can use it too:

- **`@mapez/geometry`,** without dependencies: the short way over 180°, areas around a pole, and cutting shapes at a meridian or a circle. `avwx-ts` and `cap-alerts-ts` have the same code twice today, and `mapi-proj4` and the toolkit have some of it as well.
- **The edge of each projection** in `mapi-proj4`: the meridian where the map is cut, or a circle around its middle, from the table above.
- **How many meters a unit has.** Many systems of the USA are in feet, and the scale of a map is wrong by a factor of 3.3 without it.

**In `wmts-ts`:** the tile grids of OGC for these systems, since WMTS needs one for each. `@wmts-ts/grid` only has web mercator and those of NASA for `EPSG:3413` and `EPSG:3031`. WMS needs none.

## Decisions

Those that are open have what I recommend.

1. **How an application names the systems: decided.** In one module, for all plugins, as [above](#goal). A new one is one more line there. The core stays without projections. The module is the one that `shapefile` has already for its files. The systems are known when the application starts.
2. **What a line between two positions is: open.** Straight in degrees, as GeoJSON defines it, so that a parallel is a curve at the pole. The other ways are straight on the map, as today, or the shortest way over the earth. `EPSG:3857` stays as it is.
3. **Shapes at the edge of a projection: open.** They are cut there, with `@mapez/geometry`. It would be the first dependency of the toolkit.
4. **Past 180° in `EPSG:3857` and `EPSG:4326`: open.** They get it too. An image over the Pacific then has both sides, where one is empty today.
5. **The outline at 180°: open.** It is left out where files only cut a shape there, on all maps where 180° is not the edge. The areas of `avwx` do that already.
6. **The first release: decided.** 0.19.0 has `EPSG:3395`, `EPSG:5041` and `EPSG:5042`, besides `EPSG:3857` and `EPSG:4326`, after the third step. The rest can come in 0.20.0.

## Order

1. **The option, other Mercator maps, and what is past 180°.**
2. **Maps where north is not up:** lines that bend, the outline at 180°, and directions.
3. **Images on the ground in `kml`,** and outdated images by system.
4. **`@mapez/geometry`, the edges and the units** in MapEZ, and the tile grids in `wmts-ts`. They can be done at the same time as the steps before, in sessions there.
5. **Cutting at the edge,** which finishes all the others.
6. **A demo with several maps,** such as the poles, with `@mapez/leaflet-proj4`. The guide, and a `DESIGN.md` in place of this plan.

## Tests

- **Every projection of proj4js** in the 40 definitions that the toolkit is tested with: each position of a shape is where `mapi-proj4` puts it, and nothing is drawn beyond the edge.
- **A direction** is right when the wind barb points to where a place in that direction is.
- **Each plugin** in one map of a pole and one conic map, in Chromium, Firefox and WebKit, with clicks.
- **The 610 images, clicks and legends of 0.17.0** stay the same, but for those past 180°.
- **Time:** the countries in each kind of map, against `EPSG:3857`.

## Left out

- **Data that is not in WGS 84.** Files are converted when they are read, as now, and only `shapefile` has other systems.
- **Heights,** which come with [the 3D globes](PLAN.md#3-3d-globes).
- **Faster projecting of many positions,** which is [an issue of MapEZ](https://github.com/jjwtay/MapEZ/issues/21) and stops nothing here.
