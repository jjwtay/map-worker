# Aviation weather in a web worker

A map with all layers of `@map-worker/avwx`, how the loading of each goes, and the reports at the place of a click. It is not published, and only for development.

```sh
npm run demo:avwx        # in the root of the repository, on the sources of the packages
```

**It is not official, and it does not replace a weather briefing.**

`weather-proxy.ts` is the proxy at `/proxy?url={url}`, which loads the files of the Aviation Weather Center and nothing else. It is for one person on one computer, so do not put it on the web.

The map comes from `@mapez/leaflet-wc`, which is not published. It is in the `vendor/` folder of the demo with KML.
