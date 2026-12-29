# Plan: GPX

Agreed on December 28, 2026, with the [decisions](#decided) at the end. The [order](#order) says what is built. [PLAN.md](PLAN.md) has the design that this adds to, and [KMLPLAN.md](KMLPLAN.md) that of KML, which is the closest to this.

## Goal

`@map-worker/gpx`: a layer plugin that reads GPX files in the worker and draws their tracks, routes and waypoints. It says how long and how high each track is, and gives its profile for a chart.

```ts
const rides = await worker.use(
  gpx({
    url: "/gpx.js",
    layers: [{ name: "rides", files: [{ id: "monday", data: "/monday.gpx" }] }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(rides);
```

- **It is a layer plugin like `features`.** It has the data and knows no protocol, so the core and the server plugins are not changed.
- **A few small files work without it:** `toGeoJson` of `@gpx-ts/geojson` turns them into `data` for `features`, which can also edit them. The guide should say so.
- **This package is for many files and long tracks.** What it adds is reading in the worker without stopping the map, drawing only the positions that can be seen, the numbers of each track, and its profile.

## What was measured

On December 28, 2026, with `gpx-ts` 0.2.2, `@xmlez/adapter-sax` 0.20 and `@map-worker/features` 0.13. The tracks are made up: one position each second, with elevation, time, heart rate and cadence, as a watch of Garmin writes them.

### Reading

In Node.js, in milliseconds:

| Track             | File    | `parseGpx` | `toGeoJson` | `trackStats` |
| ----------------- | ------- | ---------- | ----------- | ------------ |
| 3,600 positions   | 1.1 MB  | 60         | 13          | 2            |
| 36,000 positions  | 11.4 MB | 447        | 116         | 14           |
| 200,000 positions | 63.2 MB | 3,009      | 748         | 112          |

- **`parseGpx` is one step.** The worker draws nothing meanwhile, and the loading cannot be stopped.
- **It can be read in pieces.** `splitXml` of `@xmlez/adapter`, which reads KML too, was tried with `trk`, `rte` and `trkseg` as containers. All positions, tracks and segments were right. 36,000 positions came in 174 pieces and took 574 ms in all, 3 ms for each on average and 18 for the longest. With 200,000 the longest took 85 ms.
- **300 files of one hour took 17.5 seconds** with `parseGpx` and `toGeoJson`, for 341 MB. So they are to be read one after the other, each on the map as soon as it is there.

### Drawing

An image of 256 by 256 pixels with `features`, in milliseconds. It is the median of 7. All tracks begin at the same place, as those of one person do, so the 300 are all in the image. "Seen" leaves out positions that are less than half a pixel from the one before:

| Tracks                   | Positions | Chromium | Firefox | WebKit |
| ------------------------ | --------- | -------- | ------- | ------ |
| 1, from far away         | 36,000    | 31       | 35      | 189    |
| 1, from far away, seen   | 766       | 1        | 3       | 11     |
| 300, from far away       | 1,080,000 | 457      | 562     | 1,513  |
| 300, from far away, seen | 23,564    | 14       | 18      | 26     |
| 300, close               | 1,080,000 | 434      | 477     | 658    |
| 300, close, seen         | 357,333   | 149      | 174     | 239    |

- **A map has some 10 to 25 images,** so 300 tracks would take many seconds without this.
- **What is outside of the image is still in the last row.** The pieces of `shapefile` leave that out as well.

### With the package

300 files of one hour, 341 MB in all, 4 at the same time:

|                                         | Chromium | Firefox | WebKit |
| --------------------------------------- | -------- | ------- | ------ |
| The first one is loaded, in ms          | 371      | 457     | 346    |
| All are loaded, in seconds              | 13       | 39      | 17     |
| A message waits meanwhile, median in ms | 12       | 13      | 15     |
| A message waits, the longest of 100     | 34       | 66      | 35     |
| An image of all from far away, in ms    | 13       | 18      | 41     |
| An image with all of them close, in ms  | 113      | 133     | 192    |

Firefox was measured before the files shared their turns, and its first, third and fourth row after that with 100 files.

### The profile

In milliseconds, for a track with elevation, time, heart rate and cadence:

| Positions | Asked for | Chromium | Firefox | WebKit |
| --------- | --------- | -------- | ------- | ------ |
| 3,600     | 500       | 0.9      | 1       | 1      |
| 200,000   | 1,000     | 18       | 14      | 10     |
| 200,000   | all       | 99       | 74      | 47     |

Reading the values made loading a tenth to a fifth slower: 100 files of one hour take 5.3 seconds in Chromium, 9.8 in Firefox and 6.2 in WebKit.

## Before it

### `gpx-ts` reads in pieces

`parseGpxStream` in `@gpx-ts/parser` 0.3.0, as `parseKmlStream` of `kml-ts`:

- **Each piece is a document,** and says which track, route and segment goes on from the one before.
- **It takes a stream,** so a file need not be in memory as a whole.
- **It takes xmlez 0.20,** so that only one version of `@xmlez/adapter` is installed.

In the plugin instead, it would have to know the namespaces of both versions of GPX, and what is forgiven in files that are not valid. `gpx-ts` knows that already.

### The positions that can be seen

`shapefile` had the code that cuts shapes into pieces and leaves out what cannot be seen. It is now in `@map-worker/features/drawing`, as `prepareShape` and `visibleWkb`, and both use it.

## Layers and files

**A layer has any number of files.** That is not as in KML, where each file is a layer: a KML file is a map by itself, but a GPX file is mostly one activity, and people have hundreds. An application that wants to switch them one by one gives each a layer of its own.

| Option of a layer | What it is                                                               |
| ----------------- | ------------------------------------------------------------------------ |
| `name`, `title`   | As for `features`                                                        |
| `files`           | Each with an `id`, and `data`: a URL, or a `Blob` such as a dropped file |
| `style`, `rules`  | As for `features`, with the same types                                   |

- **`load` and `remove`** add and take away files later, any number of them at once with `load`. `status` says how far each file of a layer is.
- **`proxy` and `fetcher`** are those of the other packages, with a small copy of that code, as agreed for `avwx`.
- **`.gpx.gz` works too,** since browsers can unpack it themselves. Exports of Strava have it.
- **One file that cannot be read does not stop the others.** What is left out of a file is counted in `problems`.

## Drawing

- **Lines and circles,** with the styles and rules of `features`. A rule can ask for any field, such as `kind = 'route'` or `type = 'running'`.
- **A color in the file is used** when the layer has no `style` and no `rules`: that of the line style of TopoGrafix.
- **A legend,** with that of the rules.
- **A track over the antimeridian** is cut there, and not drawn across the whole map.
- **No name on the map,** as in `features`. A click says it.

## Features, clicks and WFS

There is one feature for each track, route and waypoint, in a `MemoryStore`. They can only be read.

| Field                                                 | What it has                                              |
| ----------------------------------------------------- | -------------------------------------------------------- |
| `file`, `kind`                                        | The `id` of the file, and `track`, `route` or `waypoint` |
| `name`, `cmt`, `desc`, `src`, `type`, `number`, `sym` | As in the file                                           |
| `links`                                               | A list, as JSON                                          |
| `time`, `elevation`                                   | Of a waypoint                                            |
| `start`, `end`, `duration`, `movingDuration`          | Of a track or route with times, in seconds               |
| `distance`                                            | In meters                                                |
| `gain`, `loss`, `lowest`, `highest`                   | In meters                                                |

- **So WFS can find** all rides over 50 km of a month, or those that touch an area.
- **`gain` and `loss` leave out changes below 3 meters.** GPS varies by some meters when nothing moves, which adds up to a climb that nobody made. `gpx-ts` advises 3 to 5. It is an option.
- **The values of each position are no field.** For 36,000 positions they are 1.2 MB of JSON.

### The profile

A request gives the values along a track, for a chart: distance, elevation, time, heart rate, cadence, power, speed and temperature, those that it has.

```ts
const { distance, elevation, heartRate } = await rides.request({
  type: "profile",
  layer: "rides",
  id,
  most: 500,
});
```

- **`most`** is how many positions the chart has room for. The highest and the lowest of each value stay in, and the others follow the elevation.
- **They are typed arrays,** which take little memory and are quick to send.
- **With the longitude and latitude,** so that the page can show on the map what is under the pointer in the chart.

## Dependencies

Agreed, as `AGENTS.md` asks for with runtime dependencies:

| Package              | Version                 | License | What it is for                          |
| -------------------- | ----------------------- | ------- | --------------------------------------- |
| `@gpx-ts/parser`     | The one with the pieces | MIT     | Reads GPX 1.0 and 1.1                   |
| `@gpx-ts/extensions` | The same                | MIT     | Heart rate, power and so on, and colors |
| `@gpx-ts/stats`      | The same                | MIT     | Distance, duration and climb            |
| `@xmlez/adapter-sax` | 0.20.0 or later         | MIT     | Reads XML in a worker                   |

- **They bring** `@gpx-ts/gpx10`, `@gpx-ts/gpx11` and `@xmlez/adapter` (MIT), and `sax` (BlueOak-1.0.0).
- **`@gpx-ts/geojson` is not needed.** It drops segments with one position, and at the end of a piece there can be one. The names of the properties are the same as there.
- **From this repository** it needs `@map-worker/core` as a peer dependency, and `@map-worker/features`.
- **The size** of all of them, with the plugin of `features`, is 176 kB, or 43 kB with gzip. The code of this package comes on top. Only the worker loads it.

## Privacy

Tracks show where people live. **Nothing leaves the browser:** files that are dropped are only read by the worker, and links in a file are never loaded. The guide says so, and that a `proxy` sees the addresses of the files that go through it.

## The demo

A map with tracks that are made up, a list of them with their distance and climb, a profile whose position is shown on the map, and own files that are dropped on it. They stay on the computer.

## Left out of the first version

- **Coloring a line by its values,** such as speed or heart rate. It is the first that should come after, and the values are there for it.
- **Editing and writing GPX.** `features` with `@gpx-ts/geojson` does that for small files.
- **Symbols of waypoints.** GPX has only their names, such as `Flag, Blue`, and each program has images of its own.
- **Zips, and FIT and TCX files,** which exports of Garmin and Strava have as well.
- **Saving in IndexedDB.** The application can keep the files.

## Order

Each step is a pull request, with tests first:

1. **`parseGpxStream` in `gpx-ts`,** and its release. Done.
2. **The positions that can be seen,** from `shapefile` to `features`. Done.
3. **The package:** loading, drawing, clicks and WFS, with the numbers of each track. Then 300 files are measured in a browser. Done.
4. **The profile.** Done.
5. **The legend, the demo and the documentation.** Done. Then the release.

## Decided

1. **It is a package of its own,** for the reasons above.
2. **A layer has several files,** and not one layer for each file as in KML.
3. **Reading in pieces goes into `gpx-ts`,** and the code of `shapefile` into `features`, both before the package.
4. **The dependencies** above.
