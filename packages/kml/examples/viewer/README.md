# KML in a web worker

A map that shows KML and KMZ files. The worker reads the files, keeps them and draws them. The page only gets images, and the rows of the tree that can be seen. It is not published.

```sh
npm run demo:kml        # in the root of the repository, on the sources of the packages
npm run build && npm run demo:kml:build   # writes dist/, which can be in any folder of a site
```

- **`page/`** has the page, with the rows of the tree and the settings.
- **`worker/`** has the plugin of `@map-worker/kml`, which here also says how long it takes to draw. `contract.ts` has that event.
- **`public/`** has the files that come with the demo. The other suggestions are downloaded from the web when they are chosen.
- **`scripts/linked-styles.ts`** writes `public/linked-styles.kmz`.

## Files from other sites

A site has to allow requests of the page (CORS). For those that do not, `npm run demo:kml` has a proxy at `/proxy?url={url}`, which is used unless the settings have another. It is for one person on one computer, so do not put it on the web. The built demo has none: enter the address of your own in the settings.

## The packages in `vendor/`

- `@kml-ts/parser` is a build that is newer than 0.10.1, although it has the same version. It reads styles from the other files of a KMZ, and several holes in one `<innerBoundaryIs>`. 0.11.0 replaces it, once all packages that it needs are published.
- `@mapez/leaflet-wc` is not published.

Once both are, replace the `file:` entries in the root `package.json`, and delete the folder.
