# Getting started

Install the core and a protocol, which here is XYZ:

```sh
npm install @map-worker/core @map-worker/xyz
```

The packages are ES modules only, and need a browser with `OffscreenCanvas`: Safari has it since
16.4.

## Write a plugin

A plugin is the default export of a module of its own, which the worker loads. This one draws one
circle, at the same place on the map whatever part of it is asked for:

```ts [src/circle.ts]
import type { LayerPlugin, MapLayer, PluginImage, RenderRequest } from "@map-worker/core/plugin";

/** Berlin in web mercator, and a radius, in meters. */
const [X, Y, RADIUS] = [1_491_700, 6_894_700, 100_000];

export default class CirclePlugin implements LayerPlugin {
  layers(): readonly MapLayer[] {
    return [{ name: "circle", crs: ["EPSG:3857"] }];
  }

  render({ bbox: [west, , east, north], width, height }: RenderRequest): PluginImage {
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d");
    if (context !== null) {
      const scale = width / (east - west);
      context.fillStyle = "crimson";
      context.arc((X - west) * scale, (north - Y) * scale, RADIUS * scale, 0, 2 * Math.PI);
      context.fill();
    }
    return canvas;
  }
}
```

[The page of the core](/packages/core#a-layer-plugin) has all that a plugin can do, such as loading
data, answering clicks and taking messages.

## Ask for a tile

```ts [src/main.ts]
import { MapWorker } from "@map-worker/core";
import { xyz } from "@map-worker/xyz";

const worker = new MapWorker();
worker.on("error", (error) => console.error(error));

// Where the module of the plugin is, which depends on the bundler: see below.
const url = import.meta.env.DEV ? "/src/circle.ts" : `${import.meta.env.BASE_URL}circle.js`;
const circle = await worker.addPlugin({ url });

const client = await worker.addProtocol(xyz());
await client.addLayers(circle);

const image = await client.getTile({ layer: "circle", z: 5, x: 17, y: 10 });

const canvas = document.createElement("canvas");
canvas.width = image.width;
canvas.height = image.height;
canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(image);
document.body.append(canvas);
```

The worker loads the plugin by its URL, so the plugin has to be a file of its own. For
[Vite](https://vite.dev), this configuration makes it one:

```ts [vite.config.ts]
import { defineConfig } from "vite";

export default defineConfig({
  worker: { format: "es" },
  build: {
    target: "es2022",
    rolldownOptions: {
      input: { index: "index.html", circle: "src/circle.ts" },
      // Keeps the default export of the plugin, which nothing else imports.
      preserveEntrySignatures: "strict",
      output: {
        entryFileNames: ({ name }) => (name === "circle" ? "circle.js" : "assets/[name]-[hash].js"),
      },
    },
  },
});
```

[Bundlers](/guide/bundlers) has more about this.

## In a map

A map library with layers that you draw yourself takes it from here. Three things matter:

- **Abort what is gone.** Give each request a `signal`, and abort it when the tile is not on the map
  any more. The worker then does not draw it.
- **Ask for sharp images** with `pixelRatio: devicePixelRatio`.
- **Ask again for what is outdated.** A plugin can say that its images are not right any more:

```ts
client.on("outdated", ({ layer, areas = [] }) => {
  const boxes = areas.filter(({ crs }) => crs === "EPSG:3857").map(({ bbox }) => bbox);
  // Ask again for the tiles of this layer in these boxes, or for all of them when there is no box.
});
```
