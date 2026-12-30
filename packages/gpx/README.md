# @map-worker/gpx

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows GPX files: the tracks, routes and waypoints of sports watches, phones and navigation devices. It reads them in the web worker with [gpx-ts](https://github.com/jjwtay/gpx-ts), draws them, and says how long and how high each track is.

It is for many files and long tracks. For a few small files, `toGeoJson` of `@gpx-ts/geojson` makes data for [`@map-worker/features`](https://github.com/jjwtay/map-worker/tree/main/packages/features), which can also edit them.

[A demo](https://jjwtay.github.io/map-worker/demo/gpx/) shows it with tracks that are made up, and with your own files. They stay on your computer.

```sh
npm install @map-worker/core @map-worker/gpx @map-worker/wms
```

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/gpx.ts
export { default } from "@map-worker/gpx/plugin";
```

```ts
import { MapWorker } from "@map-worker/core";
import { gpx } from "@map-worker/gpx";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const rides = await worker.use(
  gpx({
    url: "/gpx.js",
    layers: [{ name: "rides", files: [{ id: "monday", data: "/monday.gpx" }] }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(rides);
```

- **A layer has any number of files.** To switch files on and off one by one, give each a layer of its own.
- **GPX 1.0 and 1.1** can be read, also compressed with gzip, as the `.gpx.gz` of some exports.
- **Layers can be drawn** in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).

## Files

Files can come and go later, such as those that are dropped on the page:

```ts
rides.on("message", ({ file, status }) => {
  if (status.type === "failed") {
    console.warn(`${file}: ${status.message}`);
  }
});

const files = [...input.files].map((file) => ({ id: file.name, data: file }));
await rides.request({ type: "load", layer: "rides", files });
await rides.request({ type: "remove", layer: "rides", file: "monday" });
const statuses = await rides.request({ type: "status", layer: "rides" });
```

- **`load` adds all of its files or none,** such as when there is one with the same `id`.
- **Each file is on the map as soon as it is read,** 4 at the same time. The map can be used meanwhile: 300 files of an hour each, with one position for each second, take about 15 to 40 seconds, and an image waits for some milliseconds.
- **The status of a loaded file** has the box around it, how many `features` it has, and how many `problems`: parts that could not be read, such as a position without a longitude. They are left out.
- **A file that is cut off fails,** but what was read before that stays on the map.
- **`maxBytes`** is the most that a file can have, unpacked: 250,000,000 when it is not given.

### Files from other sites

A browser only loads files from a site that allows it (CORS). There are two ways around it:

- **`proxy`** is an address with `{url}` where the link goes, such as `https://example.com/proxy?url={url}`. Your own website is loaded without it.
- **`fetcher`** is a module of yours, in place of a proxy. The worker imports it, so it has no `document`, and a bundler has to keep it as a file of its own. Its default export is a `Fetcher`. It gets every link, also those of your own website.

### Privacy

Tracks show where people live. A file that is dropped on the page is only read by the worker, and never leaves the browser. Links in a file are not loaded. A `proxy` sees the addresses of the files that go through it.

## Styles

`style` and `rules` are [those of `features`](https://github.com/jjwtay/map-worker/tree/main/packages/features#rules). A rule can ask for any field:

```ts
layers: [
  {
    name: "rides",
    rules: [
      { title: "Long", filter: { op: ">", field: "distance", value: 50_000 }, style: { stroke: "#b91c1c" } },
      { title: "Others", style: { stroke: "#1d4ed8" } },
    ],
  },
],
```

Without a `style` and `rules`, a track or route has the color of its file, when it has the line style of TopoGrafix. Waypoints are above all lines.

## Legend

[`getLegendGraphic`](https://jjwtay.github.io/map-worker/packages/wms#legends) of WMS gives a symbol for each rule, with its `title`:

```ts
const { entries } = await client.getLegendGraphic({ layer: "rides", output: "entries" });
```

The symbol is a circle when only waypoints fit the rule, and otherwise a line. The colors that files give their own tracks are not in it.

## Fields

A click, and [WFS](https://github.com/jjwtay/map-worker/tree/main/packages/wfs), give a feature for each track, route and waypoint. What a file does not say is `null`. They can only be read.

| Field                                          | What it has                                                       |
| ---------------------------------------------- | ----------------------------------------------------------------- |
| `file`, `kind`                                 | The `id` of the file, and `track`, `route` or `waypoint`          |
| `name`, `cmt`, `desc`, `src`, `type`, `number` | As in the file                                                    |
| `links`                                        | A list with the `href`, `text` and `type` of each, as JSON        |
| `sym`, `time`, `elevation`                     | Of a waypoint                                                     |
| `start`, `end`                                 | Of a track or route: its first and last time                      |
| `duration`, `movingDuration`                   | In seconds, with and without the breaks                           |
| `distance`                                     | In meters, over the ground                                        |
| `gain`, `loss`, `lowest`, `highest`            | In meters: how far it goes up and down in all, and its elevations |

So WFS can find all rides of a month over 50 km:

```ts
const { features } = await client.getFeature({
  typeName: "rides",
  filter: {
    op: "and",
    filters: [
      { op: ">", field: "distance", value: 50_000 },
      { op: ">=", field: "start", value: "2026-05-01T00:00:00Z" },
      { op: "<", field: "start", value: "2026-06-01T00:00:00Z" },
    ],
  },
});
```

`gain` and `loss` leave out changes below 3 meters, because the elevation of GPS varies by some meters when nothing moves. `minElevationChange` sets another limit.

## The profile

The request `profile` gives the values along a track or a route, for a chart. The `id` is that of the feature, as a click or WFS gives it:

```ts
const profile = await rides.request({
  type: "profile",
  layer: "rides",
  id: "monday/track/1",
  most: 500,
});

const points = Array.from(profile.distance, (meters, index) => ({
  x: meters / 1000,
  y: profile.elevation?.[index],
}));
```

- **The lists have the same length:** `longitude`, `latitude` and `distance`, and those of `time`, `elevation`, `heartRate`, `cadence`, `power`, `speed` and `temperature` that the file has. Where a single position has no such value, it is `NaN`.
- **`most`** is how many positions there can be, such as twice the width of the chart in pixels. The highest and the lowest of each value stay in, and the others are chosen so that the hills keep their shape. Without it, all positions are there.
- **`starts`** says where each segment begins. Between two of them nothing was recorded, so a chart can have a gap there.
- **`speed`** is only there when the device recorded it. Otherwise it is the `distance` between two positions by the `time` between them.
- **`longitude` and `latitude`** are for showing on the map what is under the pointer in the chart.

## License

MIT
