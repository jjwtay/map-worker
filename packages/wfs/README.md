# @map-worker/wfs

WFS for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core): the features of your layers, and not images of them. Use it for tables, search and export, to select what is in a box, and to edit.

```sh
npm install @map-worker/core @map-worker/features @map-worker/wfs
```

```ts
import { MapWorker } from "@map-worker/core";
import { features } from "@map-worker/features";
import { wfs } from "@map-worker/wfs";

const worker = new MapWorker();
const map = await worker.use(
  features({ url: "/features.js", layers: [{ name: "towns", data: "/towns.geojson" }] }),
);

const client = await worker.addProtocol(wfs());
await client.addLayers(map);

const { features: found, nextStartIndex } = await client.getFeature({
  typeName: "towns",
  bbox: [4, 50, 6, 52],
  filter: { op: ">", field: "people", value: 10_000 },
  sortBy: [{ field: "people", descending: true }],
  count: 50,
});
```

[`@map-worker/features`](https://jjwtay.github.io/map-worker/packages/features) has the features here, and its page says how to make `/features.js`. Any other plugin with [`features`](https://jjwtay.github.io/map-worker/packages/core#features) works too. The same plugin can be in WMS, WMTS and XYZ, which draw what WFS gives.

It has the operations of WFS, but neither its URLs nor its XML, since nothing leaves the browser. Other programs cannot reach it.

| Option of `wfs` | What it does                                              | Default                     |
| --------------- | --------------------------------------------------------- | --------------------------- |
| `defaultCount`  | How many features there are without a `count`             | 1000, or `maxCount` if less |
| `maxCount`      | How many features there are at most, whatever the `count` | 10,000                      |
| `timeoutMs`     | How long a request can take                               | No limit                    |
| `url`           | Where `@map-worker/wfs/server` is, if it is not found     | The file of the package     |

## Feature types

Each layer that has features is a feature type. `getFeatureTypes` gives their names, titles, fields, the conditions that they can look for, and whether they are `editable`. The event `featureTypes` tells that they have changed.

A plugin without features is refused by `addLayers`, with the code `FeaturesNotSupported`.

## Features

`getFeature` gives a `FeatureCollection` of GeoJSON, in degrees with the longitude first. All of its conditions have to be met:

| Option                | What it does                                                       |
| --------------------- | ------------------------------------------------------------------ |
| `ids`                 | Only these features                                                |
| `bbox`                | Only those in a box, in degrees                                    |
| `filter`              | Only those that meet a condition, see below                        |
| `properties`          | The names of the properties to give                                |
| `geometry`            | `false` leaves the geometries out, such as for a table             |
| `sortBy`              | The order. By id without it                                        |
| `count`, `startIndex` | The page: how many features, and how many to leave out before them |
| `signal`, `timeoutMs` | Stop waiting                                                       |

When there are more features, `nextStartIndex` is where the next page starts:

```ts
let startIndex: number | undefined = 0;
while (startIndex !== undefined) {
  const page = await client.getFeature({ typeName: "towns", startIndex });
  show(page.features);
  startIndex = page.nextStartIndex;
}
```

`countFeatures` counts them, without sending them to the page.

### Filters

A filter is a plain object:

```ts
import type { FeatureFilter } from "@map-worker/core/protocol";

const filter: FeatureFilter = {
  op: "and",
  filters: [
    { op: ">=", field: "people", value: 1000 },
    { op: "not", filter: { op: "like", field: "name", pattern: "New%" } },
  ],
};
```

There are `=`, `<>`, `<`, `<=`, `>`, `>=`, `like` (`%` is any text, and `_` one character), `isNull`, `and`, `or` and `not`, and spatial ones. Which of them a layer has is in the `filters` of its feature type. Others are refused with the code `InvalidFilter`. The spatial ones have a geometry as in GeoJSON, in degrees:

```ts
const nearby: FeatureFilter = {
  op: "dwithin",
  geometry: { type: "Point", coordinates: [5.1, 52.1] },
  meters: 500,
};
```

[`@map-worker/features`](https://jjwtay.github.io/map-worker/packages/features#spatial-conditions) has `intersects`, `disjoint`, `within`, `contains` and `dwithin`, and so do the files of `@map-worker/kml`. Those of `@map-worker/shapefile` have the conditions on fields only.

## Edits

`transaction` inserts, updates and deletes features. All of it is done, or nothing:

```ts
const { insertedIds } = await client.transaction({
  insert: [{ typeName: "towns", geometry, properties: { name: "Utrecht" } }],
  update: [{ typeName: "towns", id: "12", properties: { people: 1200 } }],
  delete: [{ typeName: "towns", id: "13" }],
});
```

- **An update only changes what it has.** Other properties stay, and so does the geometry when there is none.
- **Deletes come first, then updates, then inserts.** So the id of a deleted feature can be used again.
- **All of it has to be in layers of one plugin,** which have to be `editable`. Otherwise the code of the error is `NotEditable`. With `FeatureNotFound` or `InvalidFeature`, a change cannot be made.
- **It is not stopped once it has started.** After a `Timeout`, or when it was aborted, the changes can have been made.
- **The last one wins** when two edits change the same.
- **Edits are gone when the worker ends,** unless the plugin saves them, as `@map-worker/features` does with `persist`.

Then the event `outdated` tells the area whose images are not right any more, here and in WMS, WMTS and XYZ. A map that asks for its images again then shows every edit:

```ts
maps.on("outdated", () => redraw());
```

While a shape is dragged, draw it on the page, and make one transaction at the end. The [example](https://github.com/jjwtay/map-worker/tree/main/packages/wfs/examples/editing) does so: `npm run demo` in the repository starts it.
