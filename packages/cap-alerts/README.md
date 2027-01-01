# @map-worker/cap-alerts

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows public alerts, such as weather warnings. It loads the alerts of an agency in the web worker, keeps them up to date, and draws those that are in force. It reads the Common Alerting Protocol (CAP) 1.2 with [cap-alerts-ts](https://github.com/jjwtay/cap-alerts-ts).

**It is not a way to be warned.** Alerts can be late, missing, or without a shape and so not on the map.

```sh
npm install @map-worker/core @map-worker/cap-alerts @map-worker/wms
```

[A demo](https://jjwtay.github.io/map-worker/demo/cap-alerts/) shows it with alerts that are made up.

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/cap-alerts.ts
export { default } from "@map-worker/cap-alerts/plugin";
```

```ts
import { capAlerts } from "@map-worker/cap-alerts";
import { MapWorker } from "@map-worker/core";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const alerts = await worker.use(
  capAlerts({
    url: "/cap-alerts.js",
    layers: [{ name: "warnings", feed: "https://api.weather.gov/alerts/active.atom" }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(alerts);
```

- **`feed`** is a list of alerts, as Atom or RSS. It has to have all alerts that are in force, since one that is not in it is not shown.
- **`languages`**, such as `["fr", "en"]`, are those that are wanted, for agencies that have several.
- **Layers can be drawn** in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).

## Loading

It loads the feed every 2 minutes, and then only the alerts that are new, 6 at once. When a server refuses several in a row, it is not asked for the others until the next loading. `refreshMinutes` changes that, to 1 at the least. At first that can be many hundred, so alerts are shown as they come.

The National Weather Service of the United States allows requests of a page. Most other agencies do not (CORS). There are two ways around it:

- **`proxy`** is an address with `{url}` where the link goes, such as `https://example.com/proxy?url={url}`. Your own website is loaded without it.
- **`fetcher`** is a module of yours, in place of a proxy. The worker imports it, so it has no `document`, and a bundler has to keep it as a file of its own. Its default export is a `Fetcher`. It gets every link, also those of your own website.

## Shapes for codes

Many alerts have no shape, and only name their area with a code, such as `MDC031` for a county. In the United States those are most. The shapes belong to the agencies, so your application gives them, as a GeoJSON file whose features have the code as their `id`:

```ts
layers: [
  {
    name: "warnings",
    feed: "https://api.weather.gov/alerts/active.atom",
    shapes: { UGC: "/us-zones.json" },
  },
],
```

- **Give one kind of code.** Many alerts have the same area in several kinds, such as `SAME` and `UGC`.
- **The file is loaded once,** when an alert needs it, and not through the `proxy` or the `fetcher`. When it cannot be used, `shapesProblem` of the status says why, and it is tried again with the next loading.
- **For the United States,** [`make-zones.ts`](https://github.com/jjwtay/map-worker/blob/main/packages/cap-alerts/examples/map/zones/make-zones.ts) in the repository makes such a file of the [shapefiles of the National Weather Service](https://www.weather.gov/gis/), and [the file itself](https://github.com/jjwtay/map-worker/blob/main/packages/cap-alerts/examples/map/public/us-zones.json) is there too: 8,635 zones of April 2026 in 2.3 MB with gzip. Its borders are at most half a kilometer or so off. The zones change about once or twice a year.
- **Two fire weather zones in it are not exact:** `NCZ051` and `NCZ052`, in North Carolina, are smaller than the forecast zones with the same code, which are in the file.

## What is missing

**Show the status to your users,** since it says what is not on the map:

```ts
alerts.on("message", ({ layer, status }) => {
  if (status.type === "failed") {
    warn(`${layer}: ${status.message}. From ${status.loadedAt ?? "never"}`);
  } else if (status.type === "loaded" && status.withoutShape + status.problems > 0) {
    warn(`${status.withoutShape} without a shape, and ${status.problems} not readable`);
  }
});
```

- **`withoutShape`** is how many areas only have a code for which there is no [shape](#shapes-for-codes). They are not on the map, and WFS has them, with `null` as their geometry.
- **`problems`** is how many alerts could not be loaded or read, and `shapesProblem` why the file with the shapes cannot be used.
- **When loading fails, the alerts from before stay until they are over,** and it tries again after 1 minute. One without an end goes away after a day.

| Request   | What it does                                                                        |
| --------- | ----------------------------------------------------------------------------------- |
| `status`  | Gives the status of a layer: `loading`, `loaded` or `failed`                        |
| `refresh` | Loads a layer now, or all without a `layer`, unless that was less than a minute ago |

## What is drawn

Only alerts in force: no tests, no cancellations, and none that a later one replaced. An alert whose event begins later is in force too, and its `onset` says when that is.

An area has the color of the agency, if it gives one, or else that of the severity: red for extreme, orange for severe, yellow for moderate, blue for minor and gray for unknown. Dashes and a lighter filling are for what is only possible, such as a watch. The more severe one is on top.

The event is written in the area when there is room for it and it covers no other text of the layer. Zoom in, or click, to see what the others are. An application can also [place the texts on its own](https://jjwtay.github.io/map-worker/packages/wms#texts-of-your-own).

## Legend

[`getLegendGraphic`](https://jjwtay.github.io/map-worker/packages/wms#legends) of WMS says what the colors and dashes mean, in English:

```ts
const { entries } = await client.getLegendGraphic({ layer: "warnings", output: "entries" });
```

It has the severities, the dashes, and that an agency can give a color of its own. It is the same whatever is loaded.

## What is at a pixel

`getFeatureInfo` of WMS and WMTS gives the alerts there as GeoJSON, the topmost first, for `application/geo+json`. [`@map-worker/wfs`](https://jjwtay.github.io/map-worker/packages/wfs) finds them too:

```ts
const { features } = await wfsClient.getFeature({
  typeName: "warnings",
  filter: { op: "=", field: "severity", value: "Extreme" },
});
```

The properties are those of `AlertProperties` of `@cap-alerts-ts/geojson`, such as `headline`, `description` and `instruction`, and a `label` in English. Lists, such as `category` and `geocodes`, are JSON as text. A time that cannot be read is left out.
