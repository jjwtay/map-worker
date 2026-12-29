# Plan: public alerts

Agreed on December 28, 2026, with the [decisions](#decided) at the end. The [order](#order) says what is built. [PLAN.md](PLAN.md) has the design that this adds to, [AVWXPLAN.md](AVWXPLAN.md) that of the weather for aviation, which is the closest to this, and [LEGENDPLAN.md](LEGENDPLAN.md) that of legends.

## Goal

`@map-worker/cap-alerts`: a layer plugin that loads the alerts of an agency in the worker, such as weather warnings, and shows those that are in force. It reads the Common Alerting Protocol (CAP) 1.2 with [cap-alerts-ts](https://github.com/jjwtay/cap-alerts-ts). WMS, XYZ and WMTS show it, and WFS reads the alerts.

```ts
const alerts = await worker.use(
  capAlerts({
    url: "/cap-alerts.js",
    layers: [
      {
        name: "warnings",
        feed: "https://api.weather.gov/alerts/active.atom",
        shapes: { UGC: "/us-zones.json" },
      },
    ],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(alerts);
```

- **It is a layer plugin like `avwx`.** The core and the server plugins are not changed.
- **It is a package of its own,** for its parsers and its rules of what is in force. The change that adds it updates `AGENTS.md`.
- **One feed is one layer.** A map can show several layers at once.
- **It is not a way to be warned.** Alerts can be late, missing or without a shape, and the documentation has to say so at the top.

## What was measured

On December 28, 2026, in the evening of the United States, from one computer with Python and not in a browser.

### Feeds

| Feed                                 | A page may load it | Size     |
| ------------------------------------ | ------------------ | -------- |
| National Weather Service (NWS), Atom | Yes                | 3,291 kB |
| MeteoAlarm, Germany                  | No                 | 872 kB   |
| GDACS                                | No                 | 3,778 kB |
| Canada                               | No                 | 1,039 kB |

That of NWS is 235 kB with gzip. The others need a `proxy` or a `fetcher`, the same two options as in `avwx`.

### Alerts

- **NWS had 715 alerts, and 606 of them had no shape,** only codes. That is 85%, and nearly the same as the 488 of 553 that `cap-alerts-ts` found the day before.
- **The feed only has links,** so each alert is a request of its own, of 1.6 kB with gzip. 60 of them, 6 at once, took 6 seconds. **The first load of all 715 would take about 70 seconds at that pace.** A browser keeps its connections open and may be faster. After that, only new ones are loaded.
- **The same alerts as GeoJSON of NWS are one file,** of 283 kB with gzip. It is no CAP, and no other agency has it.

### The first load in a browser

With the plugin itself and 713 alerts of NWS, 6 at once: **61 seconds in Chromium and 60 in Firefox.** The first alerts were there after 3 seconds, and no image of the map took longer than 84 ms meanwhile. All alerts could be read. 603 of the 712 areas had no shape.

Nearly all of it is waiting, about half a second for each answer, so it depends on how many are asked for at once. 100 alerts each, in Chromium:

| At once | Time  | All 713, estimated |
| ------- | ----- | ------------------ |
| 6       | 8.5 s | 61 s               |
| 12      | 4.1 s | 29 s               |
| 24      | 2.5 s | 18 s               |

NWS refused none of these 100, but **more at once is not safe.** Trials of all 713 alerts with 24 at once, in two browsers at the same time, worked once. The next one, a few minutes later, was refused for 207 and 79 alerts, and then NWS blocked the address with status 403. Which rate it allows is not known. **So it stays at 6,** which loaded all alerts, and after 6 failures in a row the server is not asked for the others until the next loading.

With shapes, on a local server that waits half a second before each of 713 alerts, 6 at once: 60 seconds in Chromium and in WebKit, and no image of the map took longer than 62 and 151 ms.

### Shapes of zones

The 606 alerts name 954 different zones. NWS gives the shape of each one, and pages may load them:

- **One request for each zone.** The request for several zones gave no shapes, also when asked for them.
- **They are very detailed:** the mean of 60 zones was 13.6 kB with gzip, and the largest one had 17,928 positions. All 954 would be about 13 MB.
- **There are some 8,600 zones** in all, as shapefiles too, which are the source of the file: 4,779 for forecasts and 3,269 counties.

With fewer positions, for the same 60 kinds of zones:

| Largest error | Positions for each zone | With gzip | All 8,000, estimated |
| ------------- | ----------------------- | --------- | -------------------- |
| None          | 1,123                   | 7.7 kB    | 62 MB                |
| 0.002°        | 200                     | 0.8 kB    | 7 MB                 |
| 0.005°        | 86                      | 0.4 kB    | 3 MB                 |
| 0.01°         | 45                      | 0.2 kB    | 2 MB                 |

0.01° is about a kilometer. These are two samples of 60, and zones in use are often large ones at sea, so all of them may need less. Each zone was made simpler on its own, which leaves small gaps between neighbors.

## Shapes for codes

```ts
shapes: {
  UGC: "/us-zones.json";
}
```

- **A file of GeoJSON for one kind of code.** The `id` of each feature is the code, such as `MDC031`. The application has the file, since shapes belong to the agencies and change.
- **It is loaded once, and only when an alert needs it.** The worker keeps it.
- **One kind for each layer,** since an alert of NWS has the same area as `SAME` and as `UGC`.
- **An alert without a shape is never lost silently.** It cannot be drawn, so the status says how many there are, and WFS gives them, with `null` as their geometry. A page can then list them.
- **When the file cannot be loaded,** the alerts with a shape of their own are still drawn, and the status says what is wrong.
- **Not at first: loading each zone from the agency when it is needed.** It needs no file, but it was 954 requests and 13 MB for one evening.

## What is shown

- **Only alerts in force,** by `alertsInForce` of `@cap-alerts-ts/lifecycle`. Tests, exercises, drafts, cancellations and all clears are left out.
- **Only alerts that the feed has now.** An alert that was canceled can be gone from the feed together with its cancellation, and would otherwise stay until its end.
- **When loading fails, the old alerts stay until they end,** and the status says since when they are old, as in `avwx`. One without an end goes away after 24 hours.
- **What ends goes away without a download,** with a timer.
- **An alert whose event begins later is shown at once.** It is in force, and `onset` says when it begins.
- **`languages`** is the order of the languages that are wanted, for agencies that have several.

## Loading

- **Every 2 minutes by default,** and never more than once a minute. A warning of a tornado is short, so the 5 minutes of `avwx` are too long.
- **The feed first, then the alerts that are new or have another `updated`,** 6 at once. A feed that has whole alerts, as that of GDACS, needs no more requests.
- **They are shown as they come,** in groups, and not only when all are there. The status says how many are still missing.
- **One alert that cannot be read does not stop the others.** It is counted in `problems`.
- **The messages are those of `avwx`:** `status` as an event and a request, and `refresh`.

## Drawing

- **With `alertStyle` of `@cap-alerts-ts/symbols`:** the color of the agency or of the severity, dashes for what is only possible, and the event as text.
- **The higher `rank` is on top,** and of the same rank the newer one.
- **The texts are placed as in `avwx`:** none covers another of its layer, and one without room is left out until the map is closer.
- **The legend** has the five severities, and the dashes. It says that an agency can have colors of its own.

### Code that both need

`AlertStyle` has all that the `AreaStyle` of `avwx` has. `avwx` already has the areas with dashes, the places of texts, the timer, the retries, and the reports that replace each other. Three ways:

1. **Move them to `@map-worker/features`,** which both packages use already: the drawing to `@map-worker/features/drawing`, and the rest to a new entry point, such as `@map-worker/features/live`. Plugins of others can then use them too. They become public, so they need documentation and have to stay stable.
2. Copy them. That is the quickest, but every mistake is then to be fixed twice.
3. Use them from `@map-worker/avwx`. Then everybody with alerts also installs the parsers for aviation.

**Agreed:** the first. The images of `avwx` must stay the same, which its tests check.

## Clicks and WFS

- **`featureInfo`** gives GeoJSON with the properties of `@cap-alerts-ts/geojson`, such as `headline`, `description` and `instruction`, and a `label` in English.
- **The alerts are in a `MemoryStore`,** so WFS can filter them, such as by `severity`, and find those at a place with `intersects`. They can only be read.
- **Lists,** such as `category` and `geocodes`, are JSON as text, as in `avwx`.

## Dependencies

Agreed, as `AGENTS.md` asks for with runtime dependencies. All of them are MIT:

| Package                    | Version         | What it is for                        |
| -------------------------- | --------------- | ------------------------------------- |
| `@cap-alerts-ts/parser`    | 0.1.0 or later  | Reads alerts                          |
| `@cap-alerts-ts/feed`      | 0.1.0 or later  | Reads feeds                           |
| `@cap-alerts-ts/lifecycle` | 0.1.0 or later  | Says which alerts are in force        |
| `@cap-alerts-ts/geojson`   | 0.1.0 or later  | Turns areas into GeoJSON              |
| `@cap-alerts-ts/symbols`   | 0.1.0 or later  | The styles                            |
| `@xmlez/adapter-sax`       | 0.20.0 or later | Reads XML in a worker, as `avwx` does |

They bring `@cap-alerts-ts/cap12`, `@xmlez/adapter` and `@types/geojson` (MIT), and `sax` (BlueOak-1.0.0). From this repository it needs `@map-worker/core` as a peer dependency, and `@map-worker/features`.

## The demo

A map of the alerts of the United States, with the legend, the status, a list of the alerts without a shape, and the texts of an alert after a click.

- **It needs no proxy,** neither in development nor on the site, since NWS lets pages load its alerts.
- **It needs a file of the zones.** A script makes it from the data of NWS, with fewer positions, and it is in the folder of the demo. How large it may be is to be seen when it is there: 2 to 3 MB with gzip by the estimate.
- **It says that it is not official,** and links to the page of NWS.

## Left out of the first version

- **Signatures.** `cap-alerts-ts` keeps them and does not check them.
- **Messages to people,** such as a notification for a place. WFS has what an application needs for it.
- **Alerts of the past,** and saving them.
- **Several feeds in one layer,** such as all countries of MeteoAlarm.
- **The GeoJSON of NWS,** unless the first load is too slow in a browser. See the second step.

## Order

Each step is a pull request, with tests first. The tests use documents of their own, and never the network.

1. **The shared code:** from `avwx` to `features`, without any other change. **Done.**
2. **The alerts:** loading, what is in force, drawing, clicks and WFS, for alerts with a shape. Then the first load is measured in a browser. **Done,** and [measured](#the-first-load-in-a-browser).
3. **The shapes for codes,** and the script that makes the file of the zones. **Done.** The borders of neighbors stay the same, so there are no gaps.
4. **The legend, the demo and the documentation.** Then the release.

## Decided

1. **The shared code goes to `@map-worker/features`.**
2. **The shapes come from one file that the application has,** and nothing from the agency on its own.
3. **Only what the feed has now is shown.** For an agency whose feed drops alerts that are still in force, they would be missing here.
4. **The dependencies** above.
