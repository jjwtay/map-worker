# Plan: AIXM

Agreed on December 29, 2026, with the [decisions](#decided) at the end. The [order](#order) says what is built. [PLAN.md](PLAN.md) has the design that this adds to, [AVWXPLAN.md](AVWXPLAN.md) that of the weather for aviation, whose symbols have the same form, and [GPXPLAN.md](GPXPLAN.md) that of reading in pieces.

## Goal

`@map-worker/aixm`: a layer plugin that reads aeronautical data (AIXM 5.1, 5.1.1 and 5.2) in the worker, and draws it with the symbols of aeronautical charts: airspaces, routes, navaids, airports, obstacles. It shows the state at a moment, with digital NOTAMs in it.

```ts
const aero = await worker.use(
  aixm({
    url: "/aixm.js",
    files: [{ id: "donlon", data: "/donlon.xml" }],
    layers: [
      { name: "airspaces", types: ["Airspace"] },
      { name: "navaids", types: ["Navaid", "DesignatedPoint"] },
      { name: "airports", types: ["AirportHeliport", "RunwayElement"] },
    ],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(aero);
```

- **It is a layer plugin like `avwx`.** The core and the server plugins are not changed.
- **It is a package of its own,** for its parser, its symbols and its rules of time.
- **It is not for navigation.** The documentation says so at the top, as `aixm-ts` does.

## What was measured

On December 29, 2026, with `aixm-ts` 0.6.0. The data is that of [Donlon](https://github.com/aixm/Donlon_2025), the country that EUROCONTROL made up for tests. **No file of a real country was tried:** the server with the files of the FAA answered with an error, and the pages of EUROCONTROL that link to those of other countries refused the requests.

### The symbols

`@aixm-ts/symbols` draws them as plain `marks` for a canvas, so a worker can do it, and has no dependencies. In the whole of Donlon, with 5,102 features:

- **Every navaid, designated point, airport, obstacle, runway, airspace and route segment with a geometry has a symbol or a style.** Only the boundary of an airport has none.
- **Charts have none** for markings, aircraft stands, holding positions of taxiways, services and some others. They are not drawn.

### Reading

| File                    | Size    | With gzip | Features | In Node.js, at once |
| ----------------------- | ------- | --------- | -------- | ------------------- |
| Donlon                  | 11.6 MB | 0.8 MB    | 5,102    | 0.6 s               |
| 20 smaller copies of it | 49.3 MB | 3.8 MB    | 8,505    | 1.9 s               |

In pieces, with `splitXml` of `@xmlez/adapter` and each `hasMember` as a part, **all features were exactly the same.** In a worker, with a pause for other messages after each piece:

|                               | Chromium | Firefox | WebKit |
| ----------------------------- | -------- | ------- | ------ |
| Donlon, in seconds            | 1.0      | 2.0     | 0.8    |
| The longest piece, in ms      | 23       | 46      | 77     |
| 49.3 MB, in seconds           | 3.6      | 4.7     | 5.2    |
| The longest piece of it in ms | 24       | 45      | 269    |

### Digital NOTAMs

The 78 examples of Donlon could all be read together with the country, each at the moment when it begins. **All but two change a feature of it or add one,** such as a closed airport or a new danger area. The two are plain messages without that. Whether each state is right was only looked at for a few.

**Some have no place of their own.** The closure of a runway is a change of `RunwayDirection`, which has no geometry. So it is in the features, but nothing on the map changes.

**Others do not look different.** A VOR that is out of service has the same symbol as before, and so has the closed airport of the examples. So the plugin has to mark what is changed.

### The edges of areas

Danger areas have slanted lines along their edge, and others a band or ticks. `edgePath` makes them, and needs the whole ring, or they do not meet at the edge of an image. For the 46 areas of Donlon, in Node.js:

| Zoom | All of them, in ms | The largest one, in ms |
| ---- | ------------------ | ---------------------- |
| 6    | 4                  | 1                      |
| 10   | 27                 | 7                      |
| 14   | 410                | 117                    |
| 17   | 3,678              | 1,287                  |

**From about zoom 12 that is too slow,** and nearly all of it is outside of the image.

## Before it, in `aixm-ts`

1. **`parseAixmStream`,** as `parseGpxStream` of `gpx-ts`: each piece is a message with some of the members.
2. **An option of `edgePath` with the box that can be seen.** It leaves out what is outside, but still counts from the beginning of the ring, so that images meet.

Both are useful without this package too. [The issue](https://github.com/jjwtay/aixm-ts/issues/40) has the details.

## Files, layers and time

- **Files belong to the plugin, and not to a layer,** other than for GPX: one file has everything, and links go from one to another. Each layer says which `types` it has.
- **`load`, `remove` and `status`** as in `gpx`, with `proxy`, `fetcher`, `maxBytes`, and files with gzip.
- **`show`** hides a file or shows it again, as it does in KML for a folder. It stays loaded, but its features and its changes are gone meanwhile. So the files of two countries, or single NOTAMs, can be switched without a layer for each.
- **A digital NOTAM is a file like any other.** Its changes go into the features of the other files, also when it comes first.
- **`date`** is the moment that is shown, by default now. The request `date` changes it. Without a date, the state changes by itself when something begins or ends, with the timer of `features/live`.
- **A piece alone is not enough for the state at a date.** The baseline of a feature and a temporary change to it can be in different pieces, and the old state would then look like the current one, without a report. The same is true for links between geometries of different members, and for `chartRoles`. So the plugin first collects by the identifier of the feature, over all pieces and files, and converts what belongs together at once. A test has a baseline and its change in two pieces.
- **The text of the members stays in memory,** to read again what a NOTAM or another date changes. The objects of the parser need far more: with all of them, 49 MB of XML were 473 MB.
- **Schedules are not evaluated,** such as "Mondays, 8 to 12". `aixm-ts` does not do it. The feature has them as text.

## Drawing

- **With `chartSymbol`, `chartStyle` and `chartRoles`.** A point is a compulsory reporting point because of the routes over it, so the roles come from all files, and are found again when one is added.
- **The symbols are drawn by the code of `avwx`,** since the `marks` have the same form. It moves to `@map-worker/features/drawing`, as the areas did for `cap-alerts`.
- **Texts are placed as in `avwx`:** none covers another of its layer.
- **Each type has the scale from which it is shown,** such as lights of runways only from close. Otherwise all 5,102 features are on top of each other. An option of the layer changes it.
- **`colors`** as in `aixm-ts`, such as magenta lines.
- **What is temporary is marked:** a ring around a symbol, and a band along an area or a line, in a color of its own that the charts do not have. An option turns it off.
- **A legend** with what the types of the layer look like.

## Clicks and WFS

One feature for each geometry, in a `MemoryStore`, which can only be read.

| Field                        | What it has                                               |
| ---------------------------- | --------------------------------------------------------- |
| `file`, `identifier`         | Where it is from, and its UUID                            |
| `type`, `label`              | Such as `Airspace`, and `Danger area EAD4`                |
| `designator`, `name`, `kind` | As in the file: `kind` is the `type` of AIXM, such as `D` |
| `lower`, `upper`             | The limits of an airspace, as text                        |
| `lowerFeet`, `upperFeet`     | The same as numbers, where that is possible               |
| `isChanged`, `changes`       | Whether something is temporary, and what                  |
| `validFrom`, `validTo`       | Of the state that is shown                                |
| `properties`                 | All the others, as JSON                                   |

- **Features without a geometry are there too,** so that WFS can say which runway is closed.
- **A page finds what is linked** by its `identifier`, such as the airport of a runway.

## The demo

**Donlon with its NOTAMs,** which are under the BSD 2-Clause License. They are loaded from GitHub, always the same version, which a page may do.

- **A map** with a switch and a legend for each layer. Donlon lies in the Atlantic, so there is only sea below it.
- **A list of NOTAMs** to switch on. The date goes to the one that is chosen, and what it changes is marked on the map and listed, also when it has no place.
- **A slider for the date.**
- **A click** gives the designator, the limits, and what is temporary.
- **Own files** can be dropped on it, and stay on the computer.
- **"Not for navigation, and the country is made up"** is always visible.

## Dependencies

| Package              | Version                 | License | What it is for                        |
| -------------------- | ----------------------- | ------- | ------------------------------------- |
| `@aixm-ts/parser`    | The one with the pieces | MIT     | Reads AIXM, and finds states          |
| `@aixm-ts/geojson`   | The same                | MIT     | Geometries, with those of `@gml-ts/*` |
| `@aixm-ts/symbols`   | The one with the box    | MIT     | Symbols and styles                    |
| `@xmlez/adapter-sax` | 0.20.0 or later         | MIT     | Reads XML in a worker                 |

- **`@aixm-ts/symbols` has the icons of the AIXM team,** which are under the BSD 3-Clause License.
- **The size is 296 kB with gzip,** which is about six times that of `gpx`: the parser knows the whole schema, for two versions. With AIXM 5.1 and 5.1.1 only, it is 188 kB. Only the worker loads it, once.
- **From this repository** it needs `@map-worker/core` as a peer dependency, and `@map-worker/features`.

## Left out of the first version

- **Instrument procedures,** for which `aixm-ts` has no symbols.
- **Airspaces made of others,** and volumes that are taken away from others. They need the geometry of the others, which `aixm-ts` does not compute.
- **Parts of a border between two countries** as the edge of an airspace, for the same reason.
- **Schedules,** heights in 3D, and writing AIXM.

## Order

Each step is a pull request, with tests first:

1. **Done: `parseAixmStream` and the box of `edgePath` in `aixm-ts`,** and its release.
2. **Done: the drawing of symbols** from `avwx` to `features/drawing`. The images of `avwx` stay the same.
3. **Done: the package:** loading, layers, symbols and areas, texts and scales, clicks and WFS. Then a file of a real country is measured.
4. **Done: time:** the date, NOTAMs, and the changes by themselves.
5. **Done: the legend, the demo and the documentation.** Then the release.

## Decided

1. **Files belong to the plugin,** and layers choose types. The request `show` hides a single file.
2. **All three versions of AIXM,** for 296 kB, since a page mostly does not know what it gets. An entry point without AIXM 5.2 can come later, when somebody needs it.
3. **The two additions go into `aixm-ts`** before the package.
4. **NOTAMs and the date are in the first version.** A file can have several states of a feature, so a moment has to be chosen anyway.
