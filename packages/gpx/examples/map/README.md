# Tracks in a web worker

A map with tracks that are made up, a list of them, and the elevation and heart rate along the one that is chosen. Your own GPX files can be dropped on it. It is not published to npm, but [the documentation has it](https://jjwtay.github.io/map-worker/demo/gpx/).

```sh
npm run demo:gpx        # in the root of the repository, on the sources of the packages
npm run build && npm run demo:gpx:build   # writes dist/, which can be in any folder of a site
```

- **`page/`** has the page. `made-up.ts` writes the GPX files of the examples: only their towns and peaks are real.
- **`worker/`** has the file that the worker loads: the plugin.

Files that are dropped are only read by the worker, and stay on the computer.

The page also uses what all demos share, from [`examples/shared`](../../../../examples/shared).

The map comes from [`@mapez/leaflet-wc`](https://www.npmjs.com/package/@mapez/leaflet-wc).
