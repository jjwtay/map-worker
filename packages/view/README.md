# @map-worker/view

Images of a whole 3D view for [`@map-worker/core`](https://github.com/jjwtay/map-worker/tree/main/packages/core). Plugins draw them in a web worker for a camera, so what they draw can have a height. Show the image on a canvas over your globe while the camera is still.

```sh
npm install @map-worker/core @map-worker/view
```

It knows no globe. The camera is an object of yours, which goes to the plugins as it is. It only needs the `width` and `height` of the screen, in pixels of the page:

```ts
import type { ViewCamera } from "@map-worker/view/plugin";

export interface GlobeCamera extends ViewCamera {
  readonly position: readonly [x: number, y: number, z: number];
  readonly direction: readonly [x: number, y: number, z: number];
}
```

```ts
import { MapWorker } from "@map-worker/core";
import { view } from "@map-worker/view";

const worker = new MapWorker();
const storms = await worker.addPlugin<StormsContract>({ url: "/plugins/storms.js" });

const client = await worker.addProtocol(view<GlobeCamera>());
await client.addLayers(storms);

const image = await client.getView({
  layers: ["storms"],
  camera,
  pixelRatio: devicePixelRatio,
});
```

The image is an `ImageBitmap` of the whole screen. With a `pixelRatio` of 2, it has twice as many pixels each way. A `signal` aborts the request, such as when the camera moves again. Several layers can be in one image, the first at the bottom.

| Option of `view` | What it does                                                                | Default                 |
| ---------------- | --------------------------------------------------------------------------- | ----------------------- |
| `timeoutMs`      | How long an image can take. Each can have its own                           | No limit                |
| `url`            | The URL of `@map-worker/view/server`, when that file is not found by itself | The file of the package |

Some bundlers put the small file of the server into a `data:` URL. A page whose Content Security Policy does not allow that for scripts needs the option `url`.

When a plugin has changed, an event says so. It is only about the layers that were added to this client:

```ts
client.on("outdated", ({ layer }) => {});
```

## Write a plugin for it

It is an ordinary layer plugin, with three differences. Its layers have the CRS `SCREEN`. It keeps the camera that it is sent. And it finds the pixels with that camera, and not with the box:

```ts
import type {
  LayerPlugin,
  MapLayer,
  PluginContract,
  PluginImage,
  PluginMessage,
  RenderRequest,
} from "@map-worker/core/plugin";
import { SCREEN, type ViewMessage } from "@map-worker/view/plugin";

export interface StormsContract extends PluginContract {
  readonly messages: ViewMessage<GlobeCamera>;
}

const isView = (message: PluginMessage): message is ViewMessage<GlobeCamera> =>
  message.type === "view";

export default class StormsPlugin implements LayerPlugin<StormsContract> {
  #camera: GlobeCamera | undefined;

  layers(): readonly MapLayer[] {
    return [{ name: "storms", crs: [SCREEN] }];
  }

  onMessage(message: PluginMessage): void {
    if (isView(message)) this.#camera = message.camera;
  }

  render({ width, height, pixelRatio }: RenderRequest): PluginImage {
    // Read it once: the next camera can come while this image is still being drawn.
    const camera = this.#camera;
    const canvas = new OffscreenCanvas(width, height);
    // Draw what `camera` sees, `pixelRatio` times as large as on the page.
    return canvas;
  }
}
```

A plugin can have `SCREEN` beside other CRSs, to draw tiles as well. `addLayers` is refused when none of its layers has `SCREEN`.

## Good to know

- **Use one worker for each globe.** A plugin only knows the last camera, whichever globe that was of.
- **Images are never cached,** since the core does not know the camera.
- **There is no request for what is at a pixel** yet.
- **The canvas is on top of the globe,** so its terrain and buildings do not hide what is behind them. What lies flat on the ground is better drawn as tiles, with [`@map-worker/xyz`](https://github.com/jjwtay/map-worker/tree/main/packages/xyz) or [`@map-worker/wmts`](https://github.com/jjwtay/map-worker/tree/main/packages/wmts): a globe drapes those over its terrain itself.
