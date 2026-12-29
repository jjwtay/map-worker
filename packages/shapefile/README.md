# @map-worker/shapefile

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows shapefiles. It reads them in the web worker with [shapefile-ts](https://github.com/jjwtay/shapefile-ts) and draws them, so the page only gets images.

**It is not published yet.** [Its plan](https://github.com/jjwtay/map-worker/blob/main/SHAPEFILEPLAN.md) says what is still to come.

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/shapefile.ts
export { default } from "@map-worker/shapefile/plugin";
```

```ts
import { MapWorker } from "@map-worker/core";
import { shapefile } from "@map-worker/shapefile";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const roads = await worker.use(
  shapefile({
    url: "/shapefile.js",
    layers: [{ name: "roads", title: "Roads", data: "/roads.shp", style: { stroke: "#c00" } }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(roads);
```

**Each shapefile is one layer.** It knows no protocol, so XYZ and WMTS work as well. Layers can be drawn in `EPSG:3857` and `EPSG:4326`.

## Files

`data` is one of these:

- **The URL of a `.shp`.** The worker also loads the `.dbf`, `.prj` and `.cpg` beside it. Any of them can be missing.
- **The URL of a zip,** whatever its name is.
- **A `Blob` or `File`** with a zip, or with a `.shp` alone.
- **A list of files,** as from `<input type="file" multiple>`.

When a zip or a list has several shapefiles, `path` says which one it is, such as `"data/roads"`. Without it, the layer fails with a message that lists them.

Files are loaded whole, and stay in memory. Those of a layer can have up to 250 MB together, unpacked, or as many as `maxBytes` of `shapefile()` says.

More layers can come and go later:

```ts
await roads.request({ type: "load", layer: { name: "mine", data: [...input.files] } });
await roads.request({ type: "remove", layer: "mine" });
```

A URL in `load` has to be a complete one, such as `new URL("/roads.shp", location.href).href`. In `layers` of `shapefile()` it can be relative to the page.

## How far a layer is

The plugin does not wait for the files, and the map is drawn again once they are there. Events tell how it goes, and the request `status` gives the same at any time:

```ts
roads.on("message", ({ layer, status }) => {
  if (status.type === "loaded") {
    zoomTo(status.bbox);
  } else if (status.type === "failed") {
    show(`${layer}: ${status.message}`);
  }
});
```

- **`loading`** has the `bytes` so far, and the `total` when the server says it.
- **`loaded`** has the number of `shapes`, the `bbox` in degrees, and how many `problems` the files had. A shape that cannot be read is left out, and so is one whose row in the table is deleted.
- **`failed`** has a message for people.

## Where the shapes are

- **Degrees are drawn as they are.** A file without a `.prj` has to be in degrees.
- **Web mercator** is converted.
- **Other systems,** such as UTM and state plane, are not possible yet. The layer fails with the name of the system, and is never drawn in the wrong place.
- **An old datum,** such as NAD27, is drawn as if it were WGS 84. That can be 100 meters or more beside the right place, so the status has a `warning`.

## Clicks

`getFeatureInfo` gives the records at a pixel as `application/geo+json`, the topmost first. The `id` is the number of the record in the file, from 1, and the `properties` are its attributes. Dates are text such as `2026-12-28`. An integer above 9,007,199,254,740,991 is rounded, since a number cannot hold it. The `geometry` is `null`.

## Files from other sites

Many servers do not let a page of another site read their files. `proxy` is the address of a proxy of yours, with `{url}` where the link goes:

```ts
shapefile({ url: "/shapefile.js", proxy: "https://example.com/proxy?url={url}" });
```

For anything else, such as a login, `fetcher` is the URL of a module of yours that downloads:

```ts
// src/fetcher.ts
import type { ShapefileFetcher } from "@map-worker/shapefile";

const fetcher: ShapefileFetcher = async (url, { signal }) =>
  fetch(`/files?from=${encodeURIComponent(url)}`, { signal, credentials: "include" });

export default fetcher;
```

## Large files

What cannot be seen in an image is left out before it is drawn: shapes and parts of shapes that are outside, and positions that are less than half a pixel apart. All shores of the world in full resolution, with 9.5 million positions in 161 MB, are loaded within 2 to 6 seconds from a fast server. After that, an image of 256 by 256 pixels takes 10 to 40 ms in Chromium and Firefox, and 40 to 190 ms in WebKit.
