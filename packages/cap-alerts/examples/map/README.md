# Public alerts in a web worker

A map with `@map-worker/cap-alerts`, its legend, how the loading goes, what an alert says after a click, and the alerts that are not on the map. It is not published to npm, but [the documentation has it](https://jjwtay.github.io/map-worker/demo/cap-alerts/).

```sh
npm run demo:cap-alerts        # in the root of the repository, on the sources of the packages
npm run build && npm run demo:cap-alerts:build   # writes dist/, which can be in any folder of a site
```

**Its alerts are made up, and none of them is real.** `worker/examples.ts` makes them, so the demo asks no agency for anything.

For real ones, leave out the `fetcher` in `page/main.ts`, and take the `feed` of an agency, such as `https://api.weather.gov/alerts/active.atom`. Take the notices off the page as well then, and say that it is no official source. That agency blocks who asks for too much, so do not load it again and again.

`public/us-zones.json` has the shapes of the zones of the National Weather Service. `zones/make-zones.ts` makes it, and says of what.

The page also uses what all demos share, from [`examples/shared`](../../../../examples/shared).

The map comes from [`@mapez/leaflet-wc`](https://www.npmjs.com/package/@mapez/leaflet-wc).
