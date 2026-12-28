# Plan: drawing ahead

Agreed on December 28, 2026. [PLAN.md](PLAN.md#drawing-ahead) has the goal: while the worker is idle, it draws the tiles just outside of the screen, so that they are there when the map is moved. This is about how.

## For applications

```ts
const tiles = await worker.addProtocol(xyz({ drawAhead: true }));
const wmtsClient = await worker.addProtocol(wmts({ drawAhead: true }));
```

It is off by default. Nothing else changes: `getTile` gives the same images, only sooner.

## For server plugins

`ServerHost` gets one method:

```ts
interface ServerHost {
  /**
   * Draws images into the cache while nothing else is to be done, and says nothing of those that
   * fail. The last ones that were given are drawn first. Without a cache, it does nothing.
   *
   * @returns A function that drops those that are not drawn yet.
   */
  readonly drawLater: (maps: readonly DrawOptions[]) => () => void;
}
```

- **Only drawing, and no functions.** The core can then keep all of the rules below, and a server plugin cannot break them.
- **It is added.** Server plugins that exist keep working, and so do layer plugins.
- **Layer plugins get `isAhead`** in what `render` is given, which they can ignore. One that loads data can load what the screen needs first. It was added after the measurements below.

## What the core does

- **When:** nothing that the page has asked for is running, and that for 100 milliseconds. Every call of the page counts, also queries of WFS.
- **One at a time.** So a layer plugin that does not yield makes a request wait for one image at most. The documentation has to say so.
- **A request stops it.** The request is looked at first: when it is for the same image, it joins the drawing, which goes on. Otherwise the drawing is aborted, and is tried again when the worker is idle. `Drawing` can do this already, since it only stops when nobody waits.
- **What is in the cache is skipped,** and so is the same image twice.
- **At most 1000 images wait,** each once. More than that, and the oldest are dropped. A map of 3840 by 2160 pixels gives about 190 for each layer, since those on the screen are among them.
- **An image that is outdated** is dropped as all others are. It is only drawn ahead again when the page asks for tiles beside it.

### The cache decides what it keeps

The core says which images were drawn ahead, and nothing more. How many of them are kept is up to the cache, as for all others:

```ts
interface CachedImage {
  /** Whether it was drawn ahead, so that nobody has asked for it yet. */
  readonly isAhead?: boolean;
}
```

- **`get` is only called for what the page asks for.** So a cache knows that an image which was drawn ahead is needed after all. To see whether one is there already, the core looks at `entries`.
- **A cache of one's own** can use `isAhead` or not. One that exists keeps working, and treats these images as all others. The core has no limit for it, and no option: what it needs to know is in its own `options`.
- **The core still deletes** what is outdated, in every cache. Only it knows that.

The cache of the core keeps a limit for these images, so that they do not drop those on the screen. When they take more, the oldest of them go. One that is asked for is an ordinary image from then on. The limit is an option of that cache only:

```ts
new MapWorker({ cache: { maxBytes: 512 * 1024 * 1024, maxAheadBytes: 200 * 1024 * 1024 } });
```

Without it, it is a quarter of `maxBytes`: 64 MB of the default 256 MB. More than `maxBytes` is an error.

What the ring of one layer takes, by the size of the map in pixels of the page:

| Map         | Tiles        | In the ring | Memory |
| ----------- | ------------ | ----------- | ------ |
| 1500 × 950  | 256, ratio 1 | 24          | 6 MB   |
| 1920 × 1080 | 256, ratio 2 | 30          | 30 MB  |
| 3840 × 2160 | 256, ratio 1 | 52          | 13 MB  |
| 1920 × 1080 | 512, ratio 2 | 18          | 72 MB  |

Each layer that is asked for on its own has a ring of its own, so three of them at ratio 2 need 90 MB. An application like that needs a larger cache as well.

## Which tiles

- **The page finds them.** The file of a server plugin can import nothing but types, so it has no functions for grids. With `drawAhead`, the client sends the boxes of the up to 8 tiles around the one that it asks for, never past the edge of the grid.
- **The server gives them to `drawLater`,** with the layers and all other options of the request. When a request has another resolution than the one before it for the same layers and options, the map was zoomed, so it drops what still waits for these. Several layers that are asked for in turns do not drop the tiles of each other.
- **That makes the ring.** Of the tiles around those on the screen, the others on the screen are skipped, since they are in the cache. After a move, only the new edge is left.
- **`tilesAround(grid, tile)` goes into `@wmts-ts/grid`,** since XYZ and WMTS both need it. That needs a release of `wmts-ts`. The few lines in the two server files are there twice, since these files cannot share code.

A map of 6 by 4 tiles has a ring of 24, so about twice as many tiles are drawn as without it.

## What to look out for

- **KML with regions.** A tile that is drawn ahead also loads the files that its regions need. That is what one wants for a move, but each file that arrives can make the screen be drawn again. This was measured with the photo of Google: it took 13 seconds to open and not 7, since the files of an image that is drawn ahead were loaded first. With `isAhead` they are loaded last. To keep areas apart that are outdated did not help.
- **Layers that change all the time.** Their ring is drawn again after every change. The documentation has to advise against it for these.

## Not in the first version

- **Other zoom levels,** as agreed.
- **More than one ring,** and only the direction of the move.
- **WMS:** it has no tiles.

## Order

Each step is a pull request, with tests first:

1. **`drawLater` in the core,** tested with a small protocol: idle, stopping, joining, the limit in the cache, no cache, and failures.
2. **`tilesAround` in `@wmts-ts/grid`,** and a release.
3. **XYZ and WMTS,** and the documentation.
4. **Measuring** in a built application, in Chromium and Firefox: how many tiles are there at once after a move, how long a request waits because of it, and KML with regions. Then the release.

It is good enough when a move by one tile finds all of its tiles in the cache, and no request waits for more than one image that is drawn ahead.
