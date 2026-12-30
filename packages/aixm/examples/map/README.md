# Aeronautical data in a web worker

A map with Donlon, a country that EUROCONTROL and the FAA made up for tests, and with digital NOTAMs that change it for a time. Your own AIXM files can be dropped on it. It is not published to npm, but [the documentation has it](https://jjwtay.github.io/map-worker/demo/aixm/).

**Not for navigation.**

```sh
npm run demo:aixm       # in the root of the repository, on the sources of the packages
npm run build && npm run demo:aixm:build   # writes dist/, which can be in any folder of a site
```

- **`page/`** has the page. `donlon.ts` has the addresses of the files and the NOTAMs to choose from.
- **`worker/`** has the file that the worker loads: the plugin.

The browser loads Donlon from [its repository](https://github.com/aixm/Donlon_2025), always the same version. It is under the BSD 2-Clause License. Files that are dropped are only read by the worker, and stay on the computer.

The page also uses what all demos share, from [`examples/shared`](../../../../examples/shared).

The map comes from [`@mapez/leaflet-wc`](https://www.npmjs.com/package/@mapez/leaflet-wc).
