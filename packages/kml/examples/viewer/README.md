# KML in a web worker

A map that shows KML and KMZ files. The worker reads the files, keeps them and draws them. The page only gets images, and the rows of the tree that can be seen. It is not published to npm, but [the documentation has it](https://jjwtay.github.io/map-worker/demo/kml/).

```sh
npm run demo:kml        # in the root of the repository, on the sources of the packages
npm run build && npm run demo:kml:build   # writes dist/, which can be in any folder of a site
```

- **`page/`** has the page, with the rows of the tree and the settings.
- **`worker/`** has the plugin of `@map-worker/kml`, which here also says how long it takes to draw. `contract.ts` has that event.
- **`public/`** has the files that come with the demo. The other suggestions are downloaded from the web when they are chosen.
- **`scripts/`** writes `public/linked-styles.kmz` and `public/network-links.kmz`.

The page also uses what all demos share, from [`examples/shared`](../../../../examples/shared).

## Files from other sites

A site has to allow requests of the page (CORS). For those that do not, `npm run demo:kml` has a proxy at `/proxy?url={url}`, which is used unless the settings have another. It is for one person on one computer, so do not put it on the web. The built demo has none: enter the address of your own in the settings.

The settings also show a public one to copy: `https://proxy.cors.dev/?url={url}`. It needs no key, and allows files up to 6 MB. On December 28, 2026, it gave a KML file, a KMZ file and one of 4.6 MB as they are, while corsproxy.io and cors.lol wanted a key, and AllOrigins and CodeTabs did not work. Such services come and go, so test it again when files do not load. It sees every link that goes through it.

## The map

The map comes from [`@mapez/leaflet-wc`](https://www.npmjs.com/package/@mapez/leaflet-wc).
