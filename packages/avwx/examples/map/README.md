# Aviation weather in a web worker

A map with all layers of `@map-worker/avwx`, how the loading of each goes, their legends, and the reports at the place of a click. It is not published to npm, but [the documentation has it](https://jjwtay.github.io/map-worker/demo/avwx/).

```sh
npm run demo:avwx        # in the root of the repository, on the sources of the packages
npm run build && npm run demo:avwx:build   # writes dist/, which can be in any folder of a site
```

**It is not official, and it does not replace a weather briefing.**

`weather-proxy.ts` is the proxy at `/proxy?url={url}`, which loads the files of the Aviation Weather Center and nothing else. It is for one person on one computer, so do not put it on the web. The built demo has none, and uses the public one of [proxy.cors.dev](https://proxy.cors.dev/) instead. `vite.config.ts` has its address. It sees the requests and can stop at any time.

The page also uses what all demos share, from [`examples/shared`](../../../../examples/shared).

The map comes from [`@mapez/leaflet-wc`](https://www.npmjs.com/package/@mapez/leaflet-wc).
