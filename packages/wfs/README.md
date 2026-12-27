# @map-worker/wfs

WFS for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core): the features of your layers, and not images of them. Use it for tables, search, export, or to select what is in a box.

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

There are `=`, `<>`, `<`, `<=`, `>`, `>=`, `like` (`%` is any text, and `_` one character), `isNull`, `and`, `or` and `not`, and spatial ones. Which of them a layer has is in the `filters` of its feature type. Others are refused with the code `InvalidFilter`. `@map-worker/features` has no spatial ones yet, only `bbox`.

## Changes

The event `outdated` tells in which area of a layer features have changed. Edits through WFS are [planned](https://github.com/jjwtay/map-worker/blob/main/WFSPLAN.md).
