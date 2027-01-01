# @map-worker/avwx

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows the weather for aviation. It loads the latest reports of the [Aviation Weather Center](https://aviationweather.gov/data/api/) in the web worker, keeps them up to date, and draws them with [avwx-ts](https://github.com/jjwtay/avwx-ts).

**It is not official, and it does not replace a weather briefing.** Reports can be missing, late or old.

```sh
npm install @map-worker/core @map-worker/avwx @map-worker/wms
```

[The demo](https://jjwtay.github.io/map-worker/demo/avwx/) is a map with all of its layers. Its [source](https://github.com/jjwtay/map-worker/tree/main/packages/avwx/examples/map) is in the repository, where `npm run demo:avwx` starts it.

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/avwx.ts
export { default } from "@map-worker/avwx/plugin";
```

```ts
import { MapWorker } from "@map-worker/core";
import { avwx } from "@map-worker/avwx";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const weather = await worker.use(
  avwx({ url: "/avwx.js", layers: ["sigmet", "metar"], proxy: "/proxy?url={url}" }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(weather);
```

| Product   | What it shows                                                                            |
| --------- | ---------------------------------------------------------------------------------------- |
| `sigmet`  | All SIGMETs of the world                                                                 |
| `gairmet` | The G-AIRMETs of the contiguous United States, as they are now, and freezing levels      |
| `pirep`   | The turbulence, wind shear and icing that aircraft reported in the last 90 minutes or so |
| `metar`   | The latest weather at some 5,000 airports                                                |

`layers` has the names of products, or objects for another name or title: `{ product: "sigmet", name: "hazards", title: "Hazards" }`. It knows no protocol, so XYZ and WMTS work as well. Layers can be drawn in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).

## Loading

The Aviation Weather Center does not allow requests of a page (CORS). There are three ways around it:

- **`proxy`** is an address with `{url}` where the link goes, such as `https://example.com/proxy?url={url}`. Your own website is loaded without it.
- **`fetcher`** is a module of yours, in place of a proxy. It gets every link, also those of your own website. The worker imports it, so it has no `document`, and a bundler has to keep it as a file of its own:

```ts
// my-fetcher.js
export default (url, { signal }) =>
  fetch(`/weather?file=${encodeURIComponent(url)}`, { signal, headers: { "X-App": "map" } });
```

- **`base`** is a server of yours that has the files under the same paths, such as `/data/cache/sigmets.cache.xml.gz`.

It loads the files with all current reports every 5 minutes. `refreshMinutes` changes that, to 1 at the least.

## Old weather

- **A SIGMET goes away when it is over,** also when nothing can be loaded.
- **G-AIRMETs change to those of the next moment** by themselves, every three hours. The files have them for 12 hours.
- **A PIREP or a METAR goes away two hours after it was seen.** The files have them for less, so that is only for when nothing can be loaded.
- **When loading fails, the reports from before stay,** and it tries again after 1 minute, then 2 and so on, but never later than usual. **Show that to your users,** since new reports are missing then:

```ts
weather.on("message", ({ layer, status }) => {
  if (status.type === "failed") {
    warn(`${layer}: ${status.message}. From ${status.loadedAt ?? "never"}`);
  }
});
```

| Request   | What it does                                                                                  |
| --------- | --------------------------------------------------------------------------------------------- |
| `status`  | Gives the status of a layer: `loading`, `loaded` or `failed`, with how many reports there are |
| `refresh` | Loads a layer now, or all without a `layer`, unless that was less than a minute ago           |

`problems` of a status is how many reports, or parts of them, could not be read.

## What is drawn

A SIGMET is an area in the color of its hazard, with its hazard and heights as text, such as `SEV TURB` over `250-390`, in hundreds of feet. A G-AIRMET is lighter, with a dashed edge. A freezing level is a dotted line with its height.

A PIREP is the symbol of its strongest turbulence, of wind shear and of its strongest icing, beside each other. All are drawn, also when they cover each other: what is worse is on top, with wind shear and urgent reports among the severe ones. **Reports of neither turbulence nor icing are left out,** also for WFS, unless they are urgent. Most are of airliners over the oceans, and `{ product: "pirep", plainReports: true }` has them as small aircraft.

A METAR is a station plot. **Not all have room:** those of stations that send TAFs go first, which are mostly the larger airports, and then all go by their names. Zoom in to see more. WFS has all of them at every scale. A file with all stations says which send TAFs. It is loaded once a day, and when that fails, all go by their names. Plots have Fahrenheit, miles and inches. `{ product: "metar", units: "aviation" }` has Celsius in place of Fahrenheit, and `metric` has Celsius, kilometers and hectopascals.

**An area can be there without its text.** It is only drawn when it fits in the area and covers no other text of the layer, so zoom in, or click, to see what it says. Two layers do not know of each other, so their texts can cover each other. An application can also [place them on its own](https://jjwtay.github.io/map-worker/packages/wms#texts-of-your-own).

**A SIGMET that begins later has a dotted edge, and the time in its text,** such as `FROM 1800Z`, which is UTC. It changes by itself when it begins, and keeps its id. For WFS, `validFrom` says when that is.

## Legend

[`getLegendGraphic`](https://jjwtay.github.io/map-worker/packages/wms#legends) of WMS says what the colors and symbols mean, in English:

```ts
const { entries } = await client.getLegendGraphic({ layer: "sigmet", output: "entries" });
```

- **`sigmet` and `gairmet`** have the colors of the hazards, with the short texts that the map has, such as `Turbulence (TURB)`.
- **`pirep`** has each strength of turbulence and of icing, and wind shear.
- **`metar`** has the colors of the flight categories and the cover of the sky, which are the circle of a station plot. Its wind and its numbers are not in the legend.

A legend is the same whatever is loaded, and at every scale. The symbols of `pirep` and `metar` are as large as they fit into `width` and `height`.

## What is at a pixel

`getFeatureInfo` of WMS and WMTS gives the reports there as GeoJSON, the topmost first, for `application/geo+json`. [`@map-worker/wfs`](https://jjwtay.github.io/map-worker/packages/wfs) finds them too:

```ts
import { wfs } from "@map-worker/wfs";

const features = await worker.addProtocol(wfs());
await features.addLayers(weather);
const { features: turbulence } = await features.getFeature({
  typeName: "sigmet",
  filter: { op: "=", field: "hazard", value: "TURB" },
});
```

The properties are those of `SigmetProperties`, `GairmetProperties`, `PirepProperties` and `MetarProperties` of [`@avwx-ts/geojson`](https://jjwtay.github.io/avwx-ts/packages/geojson), such as `topFtMsl` and `rawText`, and a `label` in English. The heights of G-AIRMETs are numbers here, with 0 for the surface. Where the base is the freezing level, `baseIsFreezingLevel` is `true` in place of `baseFtMsl`. `turbulence`, `icing` and `clouds` are lists, so they are JSON as text.
