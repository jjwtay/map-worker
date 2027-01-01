# Design of `@map-worker/core`

Why the core is as it is, and what was measured. [The README](README.md) says how to use it.

## The idea

A map with thousands of polygons, images and icons is too much to draw on the main thread. A worker helps, but one that draws the whole screen again for every move, also when no data has changed, is still slow.

So the worker is a small map server: messages take the place of HTTP, and it keeps the images that it answered with. A request that comes again costs nothing to draw.

- **Layer plugins** draw. They do not know which protocol asked.
- **Server plugins** turn a request into something to draw. Each has a client on the page.
- **One worker answers several protocols** with the same layer plugins, so their data is in memory once.

It began as `@wms-ts/worker`, for WMS alone. XYZ was the test that the core knows no protocol, and WMTS then needed no change to it.

## Plugins

- **Loading a plugin and offering its layers are two steps.** It is loaded once, and a message to it changes what every protocol shows. Each protocol only gets the details that it needs, such as grids.
- **What a protocol cannot offer never breaks the worker.** It uses a default where there is a sensible one. Otherwise `addLayers` says what is missing, and the other protocols are not affected.
- **`MapLayer` has facts only,** and not the `Layer` of WMS, so that a plugin imports nothing of a protocol.
- **A plugin lists the CRSs that it can draw in.** The core refuses others and never reprojects images.
- **A class, or a function that gives a plugin.** `init` is there since a constructor cannot wait. A helper such as `definePlugin` would do nothing but give types.
- **Everyone can listen to messages, in both directions.** Only the answer to a request is private.
- **A server plugin is one file that imports nothing but types,** since bundlers copy it as it is. So the core checks what several protocols have in common, with `checkDrawOptions` and `checkInfoOptions`.
- **There is no fallback for browsers without `OffscreenCanvas`.** Safari was the last to get it, with 16.4.

## Drawing

- **An image of a plugin stays its own.** The core only draws from it, since the plugin may keep it.
- **`onLayerError`** says whether an image fails with one of its layers. One without all of its layers is not kept, so the next request tries again.
- **Time counts from the call,** so waiting for other requests is part of it.
- **Plugins have to yield.** An `AbortSignal` cannot be sent to a worker, so aborting is a message, which has to get through. `scheduler.yield()` does not let it: see [below](#yielding).

## The cache

- **It has whole images only.** Whether a part of one is worth keeping is known by the plugin alone.
- **One cache, with one limit, for all protocols.** The key has all that changes the image, and the box is rounded to about a hundredth of a pixel for it. So a tile that was drawn for XYZ also answers WMTS.
- **An application can bring its own cache.** The core makes the keys and drops what is outdated, so no cache can give an old image. When it fails, the map goes on without it.
- **What the application does with its cache is up to the application.** The core only says what an image is, such as `isAhead`.
- **When it cannot be known whether an image is outdated, it is dropped.** That is so in each CRS for which the plugin gives no area.
- **The plugin gives the area in each CRS,** as the core cannot convert it without projections. A list says for which CRSs the area is known. A flag that images in all others are still right would be wrong for a cache that an application keeps, with images from before the plugin started.
- **Each change is one event, at once.** Plugins and applications decide how often they draw again.
- **An image that changed while it was drawn is not kept,** and requests for the same image share one drawing.

A layer that changes often and one that is slow to draw should not be in the same request: each change then draws both.

## Features

Layer plugins can offer their features, with `describe`, `query`, `count` and `edit`. It is optional, and knows nothing of WFS.

- **Geometries are GeoJSON here,** since a plugin should not have to write binary ones to offer features. Pages keep the answers small: see the measurements of [WFS](../wfs/DESIGN.md#what-was-measured).
- **The core checks** the layers, fields and filters, so that plugins do not have to.
- **An edit that has begun is not stopped.** After a `Timeout` it can have been made.
- **All edits of one call are for one plugin,** as two cannot be changed completely or not at all.
- **The plugin says what is outdated,** since only it knows how far a line or an icon reaches past a feature.
- **When two edit the same feature,** the last one wins.

## Tiles

- **One plain object describes any grid,** the `TileGrid` of `@wmts-ts/grid`. So nothing assumes web mercator, tiles of 256 pixels, or scales that double. The grids of NASA for the poles were the test.
- **A tile is the same for XYZ and WMTS,** and so is the function that gives its box. Their images are then the same for the cache.
- **`z` is the zoom of all maps in web mercator,** and the position of the level in other grids.
- **XYZ has one grid.** For several, it is added several times.
- **There is no TMS,** which counts the rows from the bottom, and no TileJSON. Map libraries can flip the rows, and an application that adds the layers itself has nothing to discover.

### Drawing ahead

While nothing else is to be done, XYZ and WMTS draw the ring of tiles around the screen, if `drawAhead` is on. It is off by default, since it takes battery for tiles that may never be seen.

- **The core has `drawLater` and all of the rules:** one image at a time, after 100 ms without a request, and at most 1000 that wait. A request stops it, unless it is for the same image. A server plugin cannot break these rules, since it only gives what is to be drawn.
- **The client finds the tiles around one,** since the file of a server plugin can import no functions for grids. That is also why the code for dropping old ones is in both servers.
- **The cache decides how many it keeps.** That of the core has a quarter of its bytes for them, so that they do not drop what is on the screen.
- **Plugins get `isAhead`,** and can load what the screen needs first. With a photo that is split into more than 900 KML files, the first view took 13 seconds and not 7 while the files of the ring were loaded first.
- **Other zoom levels are not drawn ahead.**

What the ring of one layer takes in memory:

| Map in pixels | Tiles        | In the ring | Memory |
| ------------- | ------------ | ----------- | ------ |
| 1500 × 950    | 256, ratio 1 | 24          | 6 MB   |
| 1920 × 1080   | 256, ratio 2 | 30          | 30 MB  |
| 3840 × 2160   | 256, ratio 1 | 52          | 13 MB  |
| 1920 × 1080   | 512, ratio 2 | 18          | 72 MB  |

## Texts

- **An application can place texts on its own,** since only it knows all that is on its map. For that, `labels: false` leaves them out of an image, and a plugin gives them as data.
- **This is in the core,** as no protocol reaches a plugin without it. Images with and without texts also need different keys in the cache.
- **Places are in degrees, with an offset in pixels.** So they stay right while the map moves, and on a globe. Pixels of an image would only be right for that one.
- **Only what is placed is a text.** Letters in a symbol stay in the image, since the symbol makes no sense without them.
- **The data has all that is needed to draw a text as the plugin does.** Tests draw the texts on an image without them, and compare each pixel with the image that has them.
- **Only WMS asks for them,** since they are for a view and not for a tile. An application with tiles adds the same plugins to WMS as well.

## Legends

- **A plugin gives entries,** each with a symbol and its text, and not one image. So a page can write the text itself, in its own font, and a screen reader can read it. WMS makes one image of them for those who want that.
- **They are not kept,** as they are small and asked for once.
- **There is no DescribeLayer.** It says where the data of a layer is, and the application has added the layer itself.

## What was measured

In December 2026, in headless Chromium on Linux (WSL2), without a GPU. Medians in milliseconds from the call until the image is on the page, with a plugin that draws one rectangle:

| Request                              | 256×256 | 1920×1080 | 3840×2160 |
| ------------------------------------ | ------- | --------- | --------- |
| The plugin alone, without the core   | 0.2     | 7.0       | 20.5      |
| One layer, not stacked, not cached   | 0.4     | 6.7       | 19.4      |
| One layer, stacked, not cached       | 0.5     | 16.4      | 55.9      |
| Three layers, stacked and cached     | 1.1     | 31.6      | 113.3     |
| **From the cache**                   | 0.1     | 6.3       | 26.1      |
| One layer as a PNG `Blob`, not drawn | 1.0     | 17.4      | 66.7      |

- **One layer is copied and not stacked,** since stacking is most of what the core adds.
- **A message** there and back takes 0.1 ms.
- **`createImageBitmap` copies faster than a canvas:** 6.3 ms and not 10.7 at 1920×1080.
- **With 307,700 polygons,** a new area took 0.55 seconds, and one from the cache 0.02 to 0.05. XYZ was as fast as WMS.

### Yielding

A drawing of 300 ms in chunks of 5 ms, which is aborted after 50 ms:

| Yield with           | Aborting works | The whole drawing takes |
| -------------------- | -------------- | ----------------------- |
| Nothing              | No             | 300 ms                  |
| `scheduler.yield()`  | No             | 301 ms                  |
| `setTimeout`         | Yes            | 521 ms                  |
| **`MessageChannel`** | Yes            | 301 ms                  |

`scheduler.yield()` goes on before the messages that wait. So `yieldToMessages` uses a `MessageChannel`.

## Not there

- **Several workers for one map.** One slow plugin holds up the others, since they share a thread. The messages have nothing that rules it out.
- **Using the part of an image that is still right** after a move at the same scale.
- **A margin in pixels for `invalidate`.** `features` makes the outdated area larger instead, by what its lines reach in the coarsest image that it drew. That can drop more images than needed.
