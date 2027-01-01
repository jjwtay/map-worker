# @map-worker/aixm

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows aeronautical data in AIXM: airspaces, routes, navaids, airports and obstacles. It reads the files in the web worker and draws them as aeronautical charts do, so the page only gets images.

**Not for navigation.** The data can be old or incomplete, and so can what this shows of it.

[A demo](https://jjwtay.github.io/map-worker/demo/aixm/) shows it with Donlon, a country that EUROCONTROL and the FAA made up, with NOTAMs that change it, and with your own files. They stay on your computer.

```sh
npm install @map-worker/core @map-worker/aixm @map-worker/wms
```

It reads AIXM 5.1, 5.1.1 and 5.2 with [`aixm-ts`](https://github.com/jjwtay/aixm-ts), and also files with gzip. A zip has to be unpacked first.

## Usage

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/aixm.ts
export { default } from "@map-worker/aixm/plugin";
```

The page gives it files and layers:

```ts
import { MapWorker } from "@map-worker/core";
import { aixm } from "@map-worker/aixm";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const data = await worker.use(
  aixm({
    url: "/aixm.js",
    files: [{ id: "donlon", data: "/donlon.xml" }],
    layers: [
      { name: "airspaces", types: ["Airspace"] },
      { name: "points", types: ["Navaid", "DesignatedPoint", "AirportHeliport"] },
    ],
  }),
);
const maps = await worker.addProtocol(wms());
await maps.addLayers(data);
```

## Files

**Files belong to all layers,** since one file has features of many types, and says something of those in others.

```ts
await data.request({ type: "load", files: [{ id: "notam-1", data: file }] });
await data.request({ type: "show", file: "notam-1", shown: false });
await data.request({ type: "remove", file: "notam-1" });
const files = await data.request({ type: "status" });
```

- **`load`** adds all of its files or none, such as when there is one with the same `id`. It is answered at once, and `message` events say how far each file is: `loading`, `loaded` or `failed`.
- **`show`** hides a file or shows it again. It stays loaded, but its features and its changes are gone meanwhile.
- **A file can have up to 1 GB,** unpacked. `maxBytes` of `aixm` changes that. A file of that size can need more memory than a browser has.
- **The files of the FAA can be read,** those of `aixm5.1.zip` when it is unpacked. Its airports are 722 MB, which takes one to two minutes and about 3 GB of memory. Its airways have no lines yet, only their points: a segment there says where it starts and ends, and has no line of its own. Its weather stations have no symbol.

## Time and NOTAMs

**A digital NOTAM is a file like any other.** What it changes is put into the features of the other files, in any order, for as long as it is in force.

```ts
await data.request({ type: "date", date: new Date("2027-03-01T12:00:00Z") });
await data.request({ type: "date" }); // Now, and later what is now then.
```

- **Without a date, it is now,** and the map changes by itself when something begins or ends. `date` of `aixm` is the one to begin with.
- **What is temporary is marked in orange:** with a ring around a symbol, and a band along an area or a line. `marksChanges: false` of a layer turns that off.
- **A NOTAM that closes a runway** changes a `RunwayDirection`, which has no place. So the surface of the runway is marked, and its `changedBy` has the UUID of the direction. Taxiways and aprons do the same.
- **What else has no place** is only found by WFS, with `isChanged`.
- **A new area that is only there for a time is not marked,** since it changes nothing. Its `validTo` says when it ends.
- **Schedules are not evaluated,** such as "Mondays, 8 to 12". The feature has them in `properties`.

## Layers

- **`types`** are the names of features in AIXM. Without them, a layer has all.
- **Layers can be drawn** in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).
- **`maxScaleDenominators`** says from which scale a type is drawn, such as `{ VerticalStructure: 1_000_000 }`. Without it, airspaces are drawn at every scale, and what is on the ground of an airport only from close.
- **`colors`** replaces those of the charts, such as `{ lines: "#a21caf" }`.
- **The symbols are those of Annex 4 of ICAO,** as [`@aixm-ts/symbols`](https://jjwtay.github.io/aixm-ts/guide/symbols) draws them. Types that charts have no symbol for, such as markings on the ground, are not drawn, but WFS has them.
- **No text covers another text or a symbol** of its layer. One without room is not drawn. So have in one layer what lies on the same lines, such as airspaces and routes. An application can also [place the texts on its own](https://jjwtay.github.io/map-worker/packages/wms#texts-of-your-own).

## Legend

[`getLegendGraphic`](https://jjwtay.github.io/map-worker/packages/wms#legends) of WMS says what the symbols and lines mean, in English:

```ts
const { entries } = await client.getLegendGraphic({ layer: "airspaces", output: "entries" });
```

It has what the types of the layer can look like, whatever is loaded. With a `scale`, it leaves out what is not drawn at it.

## Clicks and WFS

A click with the format `application/geo+json` gives the features at a pixel, and [`@map-worker/wfs`](https://github.com/jjwtay/map-worker/tree/main/packages/wfs) finds all of them, also those without a place, such as a `Runway`. There is one for each geometry, with these fields:

| Field                    | What it has                                                                       |
| ------------------------ | --------------------------------------------------------------------------------- |
| `file`, `identifier`     | Where it is from, and its UUID                                                    |
| `type`, `label`          | Such as `Airspace`, and `Danger area EAD4`                                        |
| `designator`, `name`     | As in the file                                                                    |
| `kind`                   | The `type` in AIXM, such as `D` for a danger area                                 |
| `lower`, `upper`         | The limits as text, such as `5000 FT MSL`                                         |
| `lowerFeet`, `upperFeet` | The same as numbers, whatever they are measured from                              |
| `isChanged`, `changes`   | Whether something of it is temporary, and which properties                        |
| `changedBy`              | The UUIDs of what has changed, for the surface of a runway, a taxiway or an apron |
| `validFrom`, `validTo`   | From when to when all of this is the same. `null` is open                         |
| `properties`             | All that the file says of it, as JSON                                             |

## Files from other sites

A site has to allow that a page of another one loads its files. Where it does not, there are two ways around it:

- **`proxy`** is the address of a proxy of yours, with `{url}` where the link goes. Your own website is loaded without it.
- **`fetcher`** is a module of yours that downloads, in place of a proxy. Its default export is a `Fetcher`. It gets every link, also those of your own website.

## What it does not do

- Instrument procedures, for which there are no symbols.
- The geometry of an airspace that is made of others.
- Parts of a border that are only a link to a `GeoBorder`.
