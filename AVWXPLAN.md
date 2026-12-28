# Plan: aviation weather

A draft from a discussion on December 28, 2026. The package has the four products of the first version, and is not released. The name, the dependencies, the options for loading and the order of the stations were agreed on the same day. [PLAN.md](PLAN.md) has the design that this adds to, [WFSPLAN.md](WFSPLAN.md) that of features, and [KMLPLAN.md](KMLPLAN.md) that of KML, which has the same problems with loading and icons.

## Goal

`@map-worker/avwx`: a layer plugin that loads the latest weather for aviation in the worker, keeps it up to date, and draws it with the symbols and the styles of [avwx-ts](https://github.com/jjwtay/avwx-ts). WMS, XYZ and WMTS show it, and WFS reads its reports.

```ts
const weather = await worker.addPlugin({
  url: avwxUrl,
  options: {
    layers: ["sigmet", "metar"],
    proxy: "https://example.com/proxy?url={url}",
  },
});

const maps = await worker.addProtocol(wms());
await maps.addLayers(weather);
```

- **It is a layer plugin like `features`.** It has the data and knows no protocol, so the core and the server plugins are not changed.
- **It is a package of its own,** since it needs parsers and symbols that nobody should get with GeoJSON. `AGENTS.md` limits the packages to agreed ones, so the change that adds it updates that rule.
- **It is not official.** The documentation has to say that nothing here replaces a weather briefing.

## The layers

Each product of the Aviation Weather Center (AWC) is one layer, and only those that are asked for are loaded.

| Layer     | What it draws                                     | With                      | Version |
| --------- | ------------------------------------------------- | ------------------------- | ------- |
| `sigmet`  | Areas and lines, with a text                      | `sigmetStyle`             | First   |
| `pirep`   | A symbol for turbulence, wind shear and icing     | `pirepSymbol`             | First   |
| `metar`   | Station plots                                     | `stationSymbol`           | First   |
| `gairmet` | Areas, and lines for freezing levels, with a text | `gairmetStyle`            | First   |
| `taf`     | Station plots of a period                         | `stationSymbol`           | Later   |
| IWXXM     | The international charts                          | `icaoSymbol`, `icaoStyle` | Later   |

- **Names are unique in a worker,** so an option can change them.
- **G-AIRMETs are snapshots,** each for one moment: five of them, three hours apart. The first version draws the latest one that is not after now, and the first of an issue at once. One is over after three hours, also when the next has no such hazard. Drawn together, they would cover each other.
- **TAFs come with a choice of the time.** They have periods, and one that is `TEMPO` or `BECMG` only has what changes. A request has a `time` already, so the core does not stand in the way.

## Loading

### From where

The cache files of AWC, whose URLs `getCacheUrl` of `@avwx-ts/request` gives. They have all current reports, and AWC asks to use them for more than 400. On December 28, 2026:

| File     | Download | XML      | Features | Parsing | To GeoJSON |
| -------- | -------- | -------- | -------- | ------- | ---------- |
| METAR    | 352 kB   | 3,818 kB | 5,226    | 111 ms  | 30 ms      |
| PIREP    | 111 kB   | 822 kB   | 1,597    | 18 ms   | 3 ms       |
| G-AIRMET | 57 kB    | 572 kB   | 267      | 16 ms   | 3 ms       |
| SIGMET   | 27 kB    | 216 kB   | 116      | 6 ms    | 1 ms       |

The times are the median of 7 rounds in Node.js, not in a browser.

- **They are gzip files that `fetch` does not unpack,** so the plugin uses `DecompressionStream`. A proxy may unpack them on its way, so it looks at the first two bytes and not at the headers.
- **Parsing is one step that cannot be stopped.** For METARs that is a tenth of a second or so in which no image is drawn. It yields before and after it.

### Through what

AWC sends no `Access-Control-Allow-Origin`, so a page cannot load the files itself. The application chooses one of two ways:

```ts
options: {
  proxy: "https://example.com/proxy?url={url}";
}
options: {
  fetcher: new URL("./my-fetcher.js", import.meta.url).href;
}
```

```ts
// my-fetcher.js
export default (url, { signal }) =>
  fetch(`/weather?file=${encodeURIComponent(url)}`, { signal, headers: { "X-App": "map" } });
```

- **`proxy`** is an address with `{url}` where the link goes, as in the demo with KML.
- **`fetcher`** is the URL of an ES module, whose default export takes a URL and a signal and gives a `Response`. A function cannot be sent to a worker, but the worker can import a module, as the core does with plugins. The application does not have to build a plugin file of its own for it.
- **A relative URL of the fetcher** would be relative to the worker, since the core only makes the URL of the plugin itself absolute. So the package has a function `avwx()` for the page that makes it absolute, as `kml()` does. Those who call `addPlugin` themselves give a whole URL.
- **The module runs in the worker,** so it has no `document` and no `localStorage`. A bundler has to keep it as a file of its own.
- **One of them, not both.** Both, or a module without such an export, is an error when the plugin is added. Neither is allowed too, for a page whose own server has the files: then `base` is its address, as in `@avwx-ts/request`.
- **Nothing goes through a proxy by default,** and the package names none. The demo has one for development only.

`KMLPLAN.md` has another way: `kmlPlugin({ fetch })` in a plugin file of the application. **Agreed:** both packages take the same two options, `proxy` and `fetcher`. Each has its own code for them, which is small.

### Keeping it up to date

- **Every 5 minutes by default,** with an option, and never more than once a minute: AWC writes the files that often. A file that was loaded is only parsed when its bytes are not the same as before.
- **Only what changed is drawn again.** New reports are compared with the old ones by their ids. When any is different, all images of the layer are drawn again, since the texts of other reports can move.
- **What is over goes away without a download:** a timer removes a SIGMET at its `validTo`, and changes to the next G-AIRMET. METARs and PIREPs fade out of the files themselves, but when loading fails they have to go too. Both go two hours after they were seen: the files of December 28, 2026, had those of the last 90 minutes.
- **When loading fails, the old reports stay,** and it tries again, waiting longer each time. Old weather must not look like new weather, so an event says so.
- **It never makes the plugin fail to load.** `init` does not wait for the weather, so the map is there at once, and the reports come when they are loaded.

The messages are those of KML: an event and a request `status`, which say `loading`, `loaded` or `failed`, and a request `refresh`. A failure says since when the reports are old, and when it tries again.

## Drawing

### Symbols in a worker

`@avwx-ts/symbols` gives SVG as text. **No browser can draw that in a worker.** Tried on December 28, 2026, with a station plot, in the Chromium, Firefox and WebKit of Playwright 1.66.1: `createImageBitmap` refuses SVG in all three, and there is no `Image` and no `DOMParser`. `Path2D` and text on an `OffscreenCanvas` work in all three.

The symbols only have paths, groups that are moved, and text. Three ways:

1. **`@avwx-ts/symbols` also gives the drawing as plain data:** a list of paths and texts, with their colors, widths and places. Its SVG is then written from the same list, and a small function here draws it on a canvas.
2. Read the SVG text here, with the XML parser that the plugin has anyway. That needs no change there, but breaks without a sign when a symbol gets an element that this does not know.
3. Send the text to the page, which can draw SVG, and get an image back. The page then has work to do, and needs code of ours.

**Done:** the first, as `marks` in `@avwx-ts/symbols` 0.2.0. It stays free of map libraries, and is of use to anybody with a canvas.

- **Drawn once for each `key`,** size and `pixelRatio`, and then copied. All 1,597 PIREPs have 20 images together. Each station plot is its own, so those are drawn directly and not kept.
- **Text is drawn with the fonts of the system,** so tests look at where something is, and do not compare whole images.

### Crowding

There are 5,226 METARs, and a station plot is 160 pixels wide. Without a choice they cover each other. How many are left when none may touch another, on the whole earth:

| Zoom | 160 pixels | 80 pixels |
| ---- | ---------- | --------- |
| 3    | 41         | 102       |
| 5    | 277        | 653       |
| 7    | 1,371      | 2,480     |
| 9    | 3,742      | 4,697     |

- **The choice must not depend on the image.** Otherwise a plot at the edge of a tile is in one and not in the one beside it. So it is made once for the whole earth, for each scale, and kept until the reports change.
- **Each plot has a room of 110 by 80 pixels,** a bit more than its texts. Its wind barb can reach further.
- **It goes by a fixed order of the stations,** and not by the order in the file, so that a refresh does not show others. Stations that send TAFs come first, since those are mostly the larger airports, and then all go by their name.
- **The file of stations of AWC says which ones send TAFs.** It is only loaded for the layer `metar`, and once a day, as AWC writes it. Until it is there, or when it cannot be loaded, the order is that of the names.
- **PIREPs are not thinned at first:** a severe one that is not shown is worse than two that overlap. The more severe ones are drawn on top. Of the 1,597 in the file, 1,300 have neither turbulence nor icing. Those are left out, unless they are urgent or `plainReports` asks for them.
- **Clicks only find what is drawn,** as in `features`.

### Areas

The style of an area has dashes and a text, which the `Look` of `@map-worker/features/drawing` does not have. The package draws its areas itself, with `walkWkb` and the projections from there, so `features` is not changed for it.

- **The text is in the area,** at a place that is worked out once for the whole area, not for the part in a tile. It is only drawn when it is not larger than the area.
- **No text covers another of its layer.** Each area has several places for its text. For each scale, the texts of the whole layer are placed once, the smallest areas first, so they are the same in every image. One without room is left out until the map is closer. Texts of two layers can still cover each other.
- **The dashes start at the first position of the ring,** also when that is far outside of the image, so that they fit from tile to tile.
- **An area over the antimeridian** is already split by `@avwx-ts/geojson`. The edge along 180 degrees is not part of the hazard, and is not drawn.

## Clicks and WFS

- **`featureInfo`** gives GeoJSON with the properties of `@avwx-ts/geojson`, such as `rawText`, and the `label` of the symbol.
- **The reports are in a `MemoryStore`** of `@map-worker/features/store`, so WFS can filter and sort them. They can only be read.
- **The fields are known from the start,** unlike those of KML: they are the properties, with the unit in the name, such as `windSpeedKt`. Lists, such as `clouds`, are JSON as text, since the core has no lists. Fields that people filter by, such as the worst turbulence of a PIREP, could be added later.

## Dependencies

Agreed on December 28, 2026, as `AGENTS.md` asks for with runtime dependencies:

| Package               | Version         | License | What it is for                                  |
| --------------------- | --------------- | ------- | ----------------------------------------------- |
| `@avwx-ts/awc-parser` | 0.1.0 or later  | MIT     | Reads the XML of AWC                            |
| `@avwx-ts/geojson`    | 0.1.0 or later  | MIT     | Turns reports into GeoJSON                      |
| `@avwx-ts/request`    | 0.1.0 or later  | MIT     | The URLs of the cache files                     |
| `@avwx-ts/symbols`    | 0.2.0 or later  | MIT     | The symbols and styles                          |
| `@xmlez/adapter-sax`  | 0.19.0 or later | MIT     | Reads XML in a worker, which has no `DOMParser` |

They bring `@avwx-ts/awc`, `@avwx-ts/derive`, `@avwx-ts/iwxxm`, `@xmlez/adapter` and `@types/geojson` (MIT), and `sax` (BlueOak-1.0.0).

- **From this repository,** it needs `@map-worker/core` as a peer dependency, as `features` does, and `@map-worker/features` for the store and the drawing.
- **All of `avwx-ts` that it uses is 143 kB, or 36 kB with gzip,** with the four products of the first version. Only the worker loads it.

## Left out of the first version

- **TAFs, IWXXM and a choice of the time,** see [the layers](#the-layers).
- **What AWC does not have as XML,** such as center weather advisories and winds aloft. `avwx-ts` does not read them.
- **Radar and satellite images.** They are images already, and other servers have them.
- **Reports of earlier hours,** and saving them. The files only have what is current.
- **Alerts,** such as for a SIGMET on a route.

## Order

Each step is a change of its own, with tests first. The tests use documents of AWC that are in the public domain, and never the network.

1. **This plan.**
2. **`avwx-ts`: the drawing of a symbol as data,** and a release. **Done,** as 0.2.0.
3. **The package with `sigmet`:** loading, refreshing, areas, clicks and WFS. **Done.**
4. **`pirep`,** the first symbols. **Done.**
5. **`metar`,** with the choice of stations. **Done.**
6. **`gairmet`.** **Done,** before the others, since it needs no symbols.
7. **A demo,** the documentation and the release. The demo is **done:** `npm run demo:avwx`. On December 28, 2026, it loaded all files of AWC through its proxy.

Whether it comes before or after `@map-worker/kml` and OGC API is not decided.

## Open

- SIGMETs that begin later are drawn like the others. Should they look different, or not be there yet?
