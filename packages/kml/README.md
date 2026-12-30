# @map-worker/kml

A layer plugin for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core) that shows KML and KMZ files, also KML that is compressed with gzip. It reads them in the web worker and draws them as they are meant to look, so the page only gets images.

```sh
npm install @map-worker/core @map-worker/kml @map-worker/wms
```

[The demo](https://jjwtay.github.io/map-worker/demo/kml/) shows KML and KMZ files on a map and in a tree, your own too. Its [source](https://github.com/jjwtay/map-worker/tree/main/packages/kml/examples/viewer) is in the repository, where `npm run demo:kml` starts it.

The worker loads the plugin by its URL, so make it [a file of your own](https://jjwtay.github.io/map-worker/guide/bundlers#your-plugins), with one line:

```ts
// src/kml.ts
export { default } from "@map-worker/kml/plugin";
```

```ts
import { MapWorker } from "@map-worker/core";
import { kml } from "@map-worker/kml";
import { wms } from "@map-worker/wms";

const worker = new MapWorker();
const storms = await worker.use(
  kml({
    url: "/kml.js",
    layers: [{ name: "ian", title: "Hurricane Ian", data: "/ian.kmz" }],
  }),
);

const client = await worker.addProtocol(wms());
await client.addLayers(storms);
```

**Each layer is one file,** and has the `name` that you give it. It knows no protocol, so XYZ and WMTS work as well.

## What it draws

- Placemarks with polygons, lines and points, and their icons with scale, hot spot, heading and color.
- Styles of the placemark, shared ones and style maps, also in other files of a KMZ.
- Ground overlays, also turned, with four corners, or over the antimeridian.
- What is hidden in the file is hidden at first, and can be shown.

It does not draw labels, heights, 3D models, tours, and overlays of the screen.

Layers can be drawn in web mercator and degrees, and with the option `projections` in [all systems that proj4 has](https://jjwtay.github.io/map-worker/guide/projections).

## Files

`data` is the URL of a file, or a `File` or `Blob`, which only the worker reads. More layers can come and go later:

```ts
const layers = [...input.files].map((file) => ({ name: file.name, data: file }));
await storms.request({ type: "load", layers });
await storms.request({ type: "remove", layer: "ian" });
```

- **A URL in `load` has to be a complete one,** such as `new URL("/ian.kmz", location.href).href`. In `layers` of `kml()` it can be relative to the page.
- **`load` adds all of its layers or none,** such as when another layer has one of the names.
- **It does not wait for the files.** The events do, and the map shows what there is while a large file is loading:

```ts
storms.on("message", (event) => {
  if (event.type === "status" && event.status.type === "loaded") {
    zoomTo(event.status.bbox);
  }
});
```

The request `status` gives the status of a layer at any time. It has the type `FileStatus`, as that of `gpx`, `shapefile` and `aixm`:

- **`loading`** has the `bytes` so far, and the `total` when the server says it.
- **`loaded`** has the number of `features`, which are those of [WFS](#queries-with-wfs), the `bbox` in degrees, and how many `problems` there were: parts that could not be read. `missingStyles` says how many placemarks link to a style that is not there.
- **`failed`** has a message for people. What was read before that stays on the map, with as many `features` as it says.

A file can have up to 1.5 GB, and so can the KML in a KMZ, unpacked. `maxBytes` of `kml()` changes that.

## What is in a file

A file can have thousands of folders and placemarks, so the page asks for some of them:

```ts
const { parent, nodes } = await storms.request({ type: "nodes", layer: "ian", node: 0, limit: 50 });
```

The file itself is the node 0. Each node says its name, its kind, how many `children` it has, and what is shown of it.

| Request | What it does                                                                              |
| ------- | ----------------------------------------------------------------------------------------- |
| `nodes` | Gives what is directly in a node, from `offset`                                           |
| `show`  | Shows or hides a node and all that is in it                                               |
| `place` | Gives the box of a node, the ids of its features, and its highlighted style if it has one |

The [demo](https://jjwtay.github.io/map-worker/demo/kml/) makes a tree of it.

## Network links

A `NetworkLink` in a file loads another file, from the web or from the same KMZ. What is in it becomes part of the file: the same layer, the same tree and the same features. Its node has a `link` that says how far that is: `waiting`, `loading`, `loaded`, or `failed` with a message.

- **A link that is shown is loaded** right after the file that has it. The file does not wait for it, and is `loaded` before that.
- **A hidden one is loaded once it is shown,** with the request `show`.
- **One with a `Region` is loaded once the map needs it:** see [regions](#regions).
- **The event `links` says when there is news.** Ask for the nodes again then. A file that only has links has no `bbox` before one of them is loaded, so ask for its `status` as well.
- **One that fails is no failure of the file.** It is tried again when it is hidden and shown again, or with another proxy.
- **There are limits:** up to 100 linked files for each file, and up to 5 levels of links. Links with a region have [others](#regions). A link back to a file that it is in is not followed.

```ts
kml({ url: "/kml.js", networkLinks: false });
```

This loads no linked files at all, for files of strangers.

### Refreshing

A link with the `refreshMode` `onInterval` or `onExpire` is loaded again and again. The new version takes the place of the old one in one step, on the map, in the tree and for WFS.

- **When:** after the `refreshInterval` of the link, or when the file expires, as its `NetworkLinkControl` or the headers of the server say. That is never sooner than 10 seconds with `onInterval`, a minute with `onExpire`, or the `minRefreshPeriod` of the file.
- **Only while it is shown.** One that is hidden is refreshed once it is shown again, when it is time by then.
- **When a refresh fails,** what was there stays. The `link` of the node is still `loaded`, with the reason in `outdated`, and it is tried again the next time.
- **Nodes keep their numbers** when they are there again with the same name, in the same folder. So does what is shown and hidden. The others are gone, and requests about them fail.
- **Features get new ids.** Ask for the `place` of a node again after the event `links`, when you have kept them.

### Regions

A `Region` says that something is only there while its area is on the map, and large enough. Files that are split into thousands have links with regions, so that only what is needed is loaded. The page has nothing to do for it: the worker knows which images it draws.

- **A link is loaded when an image shows some of its area,** and that has from `minLodPixels` up to, but not, `maxLodPixels` on the map. This is the root of the area in pixels of the page, as in Google Earth. The image does not wait for the file, and is outdated once that is there.
- **With `drawAhead` of XYZ or WMTS,** the files for the tiles around the screen are loaded as well, after those that the screen needs. The map is then complete almost at once when it is moved, but more files are loaded, and it can take somewhat longer until the first view is complete.
- **Folders, placemarks and overlays can have regions, too.** They are drawn at the scales where their region has the right size. Whether it is in the image makes no difference, so that a shape which reaches out of its region is not cut.
- **What is in something with a region has the same one,** unless it has its own. What comes from a link is only drawn while the region of the link has the right size.
- **The `bbox` of the status has the regions of the links in it,** and so has the request `place`, also before anything is loaded. So the map can go there.
- **Up to 1000 files of such links are kept,** and up to 30 levels. When there are more, those go that no image had for the longest time, and at least for 10 seconds. They are `waiting` again, and come back when they are needed, with what is in them shown and hidden as their files say.
- **WFS has what is loaded now,** at every scale. A list from it can have placemarks that the map does not show, and cannot have those that are not loaded.
- **One that refreshes** is loaded again when it is time and an image needs it.

`minFadeExtent`, `maxFadeExtent` and the altitudes of a region are not used.

## What is at a pixel

`getFeatureInfo` of WMS and WMTS gives the placemarks there as GeoJSON, the topmost first, for `application/geo+json`. Their property `node` is the number for the requests above.

A placemark with several kinds of geometry is several features, one for each kind, with the same `node`.

## Queries with WFS

[`@map-worker/wfs`](https://jjwtay.github.io/map-worker/packages/wfs) reads the placemarks too. They cannot be edited.

```ts
import { wfs } from "@map-worker/wfs";

const features = await worker.addProtocol(wfs());
await features.addLayers(storms);
const { features: landfall } = await features.getFeature({
  typeName: "ian",
  filter: { op: "like", field: "name", pattern: "%SEP 28" },
});
```

| Field                                         | What it has                                                    |
| --------------------------------------------- | -------------------------------------------------------------- |
| `node`, `name`, `description`                 | Every file has them                                            |
| One for each value of the `ExtendedData`      | The value, under its own name                                  |
| `kml.address`, `kml.phoneNumber`              | What the elements of the placemark with these names say        |
| `kml.timestamp`, or `kml.begin` and `kml.end` | Its time as text, as it is in the file: `2025` or `2025-01-31` |
| `kml.times`                                   | The times of the positions of a track, as JSON                 |

- **The types are those of the `Schema`** in the file: integers, numbers and booleans. All else is text, so a postal code keeps its zeros. Two schemas with other types for one name give a type that has both. A field of a `Schema` is there even when no placemark has a value for it.
- **A value that does not fit its type** is `null`, and counts as one of the `problems` in the status.
- **Data called `node`, `name` or `description`** has `data.` in front, as in `data.name`. So has data without a name, data whose name begins with `kml.`, and data with a name that every object has, such as `constructor`.
- **The fields grow while a file loads,** since the last placemark can have a new one. All are there when the status is `loaded`. A field that is not known yet is an error in a filter.
- **A file has up to 1000 of them** besides the first three. The values of any more are left out, and count as problems.
- **Filters can be spatial too,** with the [conditions](https://jjwtay.github.io/map-worker/packages/features#spatial-conditions) of `@map-worker/features`.
- **Ground overlays are not in it.** They are images, not features.

## Files from other sites

A site has to allow requests of the page (CORS), and many of those that KML files link to do not. There are two ways around it, and you can use one of them:

```ts
kml({ url: "/kml.js", proxy: "https://example.com/proxy?url={url}" });
kml({ url: "/kml.js", fetcher: "/my-fetcher.js" });
```

- **`proxy`** is an address with `{url}` where the link goes. The proxy sees every link that is loaded through it. Your own website is loaded without it. The request `proxy` changes it later, and tries images again that could not be loaded.
- **`fetcher`** is a module of yours, which the worker imports. It gets every link, also those of your own website. It has no `document`, and a bundler has to keep it as a file of its own:

```ts
// my-fetcher.js
export default (url, { signal }) =>
  fetch(`/files?from=${encodeURIComponent(url)}`, { signal, headers: { "X-App": "map" } });
```

- **Nothing goes through a proxy by default.**
- **An image that cannot be loaded is no error of the file.** An overlay is drawn as an outline, and a point as a circle. Its node has an `image` that says why, and an event with the type `images` says when that changes.

**Mind files of strangers:** a KML file can make the browser load any link that is in it, for icons, overlays and other KML files. Whoever made the file can see who looks at it. `networkLinks: false` leaves out the KML files.
