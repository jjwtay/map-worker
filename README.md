<h1 align="center">
  <!-- One image with its own background: a <picture> follows the color scheme of the system, which can differ from the theme of GitHub. -->
  <img src="docs/public/logo-banner.svg" alt="map-worker" height="120">
</h1>

A map server that runs in a web worker. Drawing thousands of shapes does not block the page, and what was drawn once comes from a cache.

**[Documentation](https://jjwtay.github.io/map-worker/)**, with a [first example](https://jjwtay.github.io/map-worker/guide/getting-started). The [plan](PLAN.md) has what comes next.

| Package                                         | What it is                                                                                                  |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| [`@map-worker/core`](packages/core)             | The worker, with its plugins, drawing and cache. It knows no protocol                                       |
| [`@map-worker/xyz`](packages/xyz)               | XYZ tiles, in any tile grid                                                                                 |
| [`@map-worker/wmts`](packages/wmts)             | WMTS: tiles in several grids, capabilities, and what is at a pixel                                          |
| [`@map-worker/wms`](packages/wms)               | WMS: capabilities, maps, and what is at a pixel                                                             |
| [`@map-worker/view`](packages/view)             | Images of a whole 3D view, for the camera of any globe                                                      |
| [`@map-worker/wfs`](packages/wfs)               | WFS: the features of layers, by box, condition and page, and edits                                          |
| [`@map-worker/features`](packages/features)     | A layer plugin for GeoJSON: it stores, draws, finds and edits features                                      |
| [`@map-worker/kml`](packages/kml)               | A layer plugin for KML and KMZ files: it reads, draws and finds what is in them                             |
| [`@map-worker/avwx`](packages/avwx)             | A layer plugin for aviation weather: SIGMETs, G-AIRMETs, PIREPs and METARs                                  |
| [`@map-worker/shapefile`](packages/shapefile)   | A layer plugin for shapefiles: it reads the parts that the map needs, and draws and finds what is in them   |
| [`@map-worker/cap-alerts`](packages/cap-alerts) | A layer plugin for public alerts, such as weather warnings (CAP)                                            |
| [`@map-worker/aixm`](packages/aixm)             | A layer plugin for aeronautical data in AIXM: it draws airspaces, routes, navaids and airports as charts do |
| [`@map-worker/gpx`](packages/gpx)               | A layer plugin for GPX files: it reads and draws tracks, and gives their length, climb and profile          |
| [`@map-worker/sld`](packages/sld)               | Map styles in SLD, for the layers of `features` and `shapefile`                                             |
| [`@map-worker/toolkit`](packages/toolkit)       | For layer plugins of your own: drawing, stores for features, loading files, and data that is loaded again   |

It began as the WMS worker of [wms-ts](https://github.com/jjwtay/wms-ts) ([#54](https://github.com/jjwtay/wms-ts/pull/54), [#55](https://github.com/jjwtay/wms-ts/pull/55)).

## Development

Needs Node.js 24.

```sh
npm install
npm run check         # formatting, lint, types, tests, build and documentation
npx playwright install --only-shell chromium firefox webkit   # once, for the next command
npm run test:browser  # the tests that need a real browser, in all three
```

`npm run test:browser -- --project firefox` runs them in one browser. On a system that Playwright does not support, `npm run test:browser:docker` runs them in its Docker image.

`npm run demo` starts a map whose parcels can be edited, with WFS and WMS.

`npm run demo:kml` starts a map that shows KML and KMZ files with [`@map-worker/kml`](packages/kml). It is [on the web](https://jjwtay.github.io/map-worker/demo/kml/) as well.

`npm run demo:avwx` starts a map with the weather for aviation, with [`@map-worker/avwx`](packages/avwx). It is [on the web](https://jjwtay.github.io/map-worker/demo/avwx/) too.

`npm run demo:shapefile` starts a map with shapefiles that are read in parts, with [`@map-worker/shapefile`](packages/shapefile). It is [on the web](https://jjwtay.github.io/map-worker/demo/shapefile/) as well.

`npm run demo:cap-alerts` starts a map with public alerts that are made up, with [`@map-worker/cap-alerts`](packages/cap-alerts). It is [on the web](https://jjwtay.github.io/map-worker/demo/cap-alerts/) too.

`npm run demo:gpx` starts a map with tracks, a list of them and their profiles, with [`@map-worker/gpx`](packages/gpx). It is [on the web](https://jjwtay.github.io/map-worker/demo/gpx/) too.

`npm run demo:aixm` starts a map with aeronautical data and NOTAMs that change it, with [`@map-worker/aixm`](packages/aixm). It is [on the web](https://jjwtay.github.io/map-worker/demo/aixm/) too.

`npm run docs:dev` shows the documentation while you edit it.

[AGENTS.md](AGENTS.md) has the conventions. Releases are versioned with [changesets](https://github.com/changesets/changesets): `npm run version`, and then `npm run release` to publish.

## License

[MIT](LICENSE)
