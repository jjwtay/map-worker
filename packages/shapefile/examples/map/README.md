# Shapefiles in a web worker

A map with the countries, the coast and the roads of [Natural Earth](https://www.naturalearthdata.com/), read in parts from GitHub, with the bytes that were read so far. The countries can be shown in several sets of colors, each of which is a style of the layer. A map style in SLD can be dropped on the map, which [`@map-worker/sld`](../../../sld) reads, and is one more choice then. The page says what of it is not drawn. So can your own shapefiles. It is not published to npm, but [the documentation has it](https://jjwtay.github.io/map-worker/demo/shapefile/).

```sh
npm run demo:shapefile        # in the root of the repository, on the sources of the packages
npm run build && npm run demo:shapefile:build   # writes dist/, which can be in any folder of a site
```

- **`page/`** has the page.
- **`worker/`** has the files that the worker loads: the plugin, `projections` with `@mapez/mapi-proj4` for files in other coordinate systems, and a `fetcher`.
- **`public/`** has `economy.sld`, the example of a style, and the indexes of the files, compressed. GitHub has the files without a `.qix`, so the `fetcher` gives these in their place. Files of your own server only need the `.qix` beside them.
- **`scripts/indexes.ts`** writes those, from the same version of Natural Earth that the map loads: `node packages/shapefile/examples/map/scripts/indexes.ts`. An index only fits its own file, so run it again when `files.ts` has another version.

The page also uses what all demos share, from [`examples/shared`](../../../../examples/shared).

Natural Earth is in the public domain. The map comes from [`@mapez/leaflet-wc`](https://www.npmjs.com/package/@mapez/leaflet-wc), and the projections from [`@mapez/mapi-proj4`](https://www.npmjs.com/package/@mapez/mapi-proj4).
