# Design of `@map-worker/toolkit`

Why the toolkit is as it is, and what was measured. [The README](README.md) says how to use it.

## Why it is a package

Seven layer plugins were made in a short time, and their common code was in `@map-worker/features` or there several times. Copies had begun to differ, such as in what a `fetcher` gets. So what a second plugin needs is here, once, and `features` is a plugin like the others.

- **It has one dependency,** `@mapez/geometry`, which cuts shapes and has no dependencies itself. MapEZ and the libraries for weather and alerts need the same code. The parsers for each format stay with their plugins.
- **It knows no protocol,** as the plugins that use it.
- **It is public,** so that plugins of others have the same.

## Loading

- **A `fetcher` gets every link** but those with `data:` and `blob:`, also those of the website of the page. An application may have reasons to see them all. A `proxy` does not get these, since it is only there for other websites.
- **A `fetcher` is a module,** since a function cannot be sent to a worker, but a worker can import a file.
- **What arrives is drawn together:** the first at once, and then after a pause that grows from a quarter of a second to one second, and is at least as long as the drawing took. A view of a photo that is split into KML files needed 141 of them. It was there after 8.1 seconds and 252 images, and without the pause after 22.8 seconds and 2,111 images.
- **`load` adds all or nothing** in every plugin, and `FileStatus` is the same for all.

## Data that is loaded again

- **`LiveLayers` is an object that a plugin uses, and no base class.** What weather and alerts load is too different to share.
- **Old data stays when loading fails,** with a status that says since when it is old. Old weather must not look like new weather.
- **What is over goes away with a timer,** and needs no download.

## Symbols and texts

- **Symbols are plain data:** paths and texts, with their places. No browser can draw SVG in a worker: `createImageBitmap` refused it in Chromium, Firefox and WebKit, and there is no `Image` and no `DOMParser`.
- **Which symbols and texts are drawn must not depend on the image,** or one at the edge of a tile is in one and not in the tile beside it. So they are chosen once for all of the layer, for each scale.
- **The order is fixed,** by what is preferred and then by name, so that new data does not show others.
- **There is one way to place texts:** collect them, find their places, draw. 3,000 texts of areas take 5 ms in Node.js, where the older code took 16.
- **The text of an area goes where the nearest edge is the furthest away,** of up to some hundred places that are tried. The tree of edges for spatial conditions finds that edge. For the 258 countries of Natural Earth at 1:10 million this takes 0.18 seconds in Node.js, where looking at every edge took 1.9. A simpler outline was as fast, but moved the texts.
- **Texts as data come from the places that are drawn,** so the two cannot differ. They are looked for in all texts of the layer and not in its features, since a text can be far from the middle of its area. That takes 2 ms for 3,000 texts of symbols, and 38 ms for 60,000.
- **Places that cover a symbol are not in the data,** as an application only sees the symbols as a part of the image.

## Shapes with many positions

`visibleShape` leaves out what cannot be seen: positions that are less than half a pixel from the one before, and most of what is outside of the image. A large shape is cut into pieces of 128 positions, each with its box, so that not every position has to be looked at.

- **Most of the time goes into the canvas,** so it has to be done before that.
- **The largest shape that was tried** has Europe, Asia and Africa in one ring of 1,160,926 positions. An image at zoom 14 needs 18,392 of them. Choosing them takes 0.2 ms, and making the pieces about 40, once.

The [measurements of GPX](../gpx/DESIGN.md#drawing) and [of shapefiles](../shapefile/DESIGN.md#drawing) show what it does for whole images.

## Projections

- **One interface for whole positions.** On a map of a pole, x depends on the longitude and the latitude.
- **`EPSG:3857` and `EPSG:4326` are built in.** All others come from a module of the application, with `@mapez/mapi-proj4`, so that nobody gets proj4js without needing it.
- **It is tested with every map projection of proj4js,** in 40 definitions: there and back, and that a box has all in it that it should.
- **A box is converted with positions all over it,** and not only along its edges, since a pole can be inside. It is made 1% larger for the curves between them.
- **Lines are straight in degrees between two positions,** as GeoJSON has it, so an area covers the same places on every map. Where such a line bends, it gets more positions: it is halved until its middle and both quarters are less than a quarter of a pixel off. Maps with straight meridians and parallels need none of that, and are drawn as before.
- **The outline is left out where a file only cut an area,** and the inside is still filled. These are the edges along 180 degrees that the same area also has on the other side, and those along a pole. Files can have the cut a tiny bit beside it, such as -179.99999999999991, so a millionth of a degree does not matter. A border that ends at 180 degrees stays.
- **`prepareShape` finds that outline once,** since what is left out of a shape later can be the edge on the other side.
- **A symbol is told where north is,** and its image is not turned, since the texts in it stay upright. It is in whole degrees, so that many symbols can share an image.
- **The systems of an application are a list that is made once, when the plugin starts.** One that is not known is an error then, and not in the first image that needs it. `MapSystems` has no constants, so that the list can grow later.

The 258 countries of Natural Earth at 1:10 million take 55 ms in `EPSG:3857`, 65 at the north pole, 27 to 71 on maps of Europe and Canada, and 180 in Mollweide, which shows parts of two other worlds. Following the lines takes no time that can be measured there, since the countries have many positions. Each is the best of three images of 512 by 512 pixels in Chromium.

[The plan](../../PROJECTIONSPLAN.md) has what is still to be done.

### The edge of a map

- **The projection says where its map ends,** with `edge`: a meridian, or a circle around its middle. Finding it can take `mapi-proj4` 30 ms, so it is asked for when something is drawn, and not for each system in the list. Maps that repeat the world have none.
- **Beyond a circle is no place.** `project` gives no finite numbers there and `unproject` nothing, so symbols, texts and clicks need no code of their own. Many projections do give a place there, such as the other side of the earth on top of this one.
- **Each line and ring is cut by itself,** and only if its box reaches the edge. Areas are filled by counting all rings together, so a hole stays a hole, and nobody has to know which rings belong together.
- **Along the edge is no border,** so the outline is cut as lines, and the inside as rings.
- **Shapes are made simpler first, and cut then,** which is faster. What a store gives unchanged is cut once for each edge.
- **A step of more than 90 degrees gets positions in between,** since `@mapez/geometry` takes the short way around the earth, and lines here go as they are written.
- **The box of something that reaches the edge is that of the whole map.** That is right for what is outdated. It is too large for measuring, so `kml` takes the parts on the map for the size of a region.
- **It is tested with all of the 40 definitions that have an edge:** what is filled is compared with the places that are in the shape and on the map.
- **How small something is that cannot be seen** is measured at 16 meridians for each parallel, and places beyond the edge do not count. Before, one of them was enough to leave nothing out. With 8 meridians, half a pixel was up to 1.5 in UTM, and with 16 it is up to 0.8.
- **One kind of map loses something:** `ob_tran` for all of the earth is torn along half a circle from pole to pole, which is neither kind of edge. It gets the largest circle without a tear, which is about half of the earth.

The countries from above, in milliseconds, before and after. Each is the best of six images:

| Map                        | Before | After |
| -------------------------- | ------ | ----- |
| `EPSG:3857`, without edge  | 57     | 57    |
| The north pole             | 66     | 71    |
| Canada                     | 65     | 84    |
| UTM, far around its zone   | 117    | 93    |
| Half of the earth          | 229    | 82    |
| All of the earth in `laea` | 81     | 111   |

### Past 180 degrees

- **Each copy of the world that an image shows is drawn as an image of its own,** with a projection whose longitudes are moved by 360 degrees. So the plugins and the stores know nothing of it, and an image away from 180 degrees takes as long as before.
- **A shape that crosses 180 degrees is drawn whole, by the first copy that finds it.** Drawn in parts, a hole can end up in another copy than its area, which is then filled. Drawn twice, it is darker where it is half transparent.
- **A copy is moved by the width of the world, and not by 360 degrees of longitude.** Maps such as Mollweide have a gap between two worlds, and 180 degrees would be on the wrong side of it.
- **What is 256 pixels beside 180 degrees counts as seen,** since symbols and texts reach over it.
- **Texts are placed without knowing the other side of 180 degrees,** so one can cover another there. They are placed once for each scale, and not for each image.
- **More than 50 copies are not drawn,** which would only be a mistake in the box.
- **A change makes the same area outdated in all copies that were drawn.** It has a box in each system that was drawn. Images in all others are outdated, and so are those in one that cannot show all of the change, such as the other side of a globe.

## Stores

- **`MemoryStore` is what plugins draw from and WFS asks.** Each store has one owner, and all others go through the core. Two plugins with one store would not know when the other has changed it.
- **Shapes leave a store as WKB,** for several boxes at once, since that is what drawing needs.
- **KML was the trial** for files that are read in pieces and get new fields while they load: for 177,023 buildings, the store takes 1.4 seconds, or 2.3 with a field for each value, beside the 29 for reading the file.

### Saving

- **Everything stays in memory,** and IndexedDB is only read at the start. Each group of edits is one transaction there, and an edit is done when it is saved.
- **One tab at a time.** Two would each have a copy, and not see the edits of the other.
- **With 100,000 polygons** of 9 points, the first start takes 4.3 seconds in Chromium and 13.4 in Firefox, a later one 2.1 and 1.2. An edit takes 1 ms.

### Spatial conditions

- **They mean what they mean in PostGIS,** which gave the expected answers for the tests. So a database would give the same.
- **What only touches** intersects, but is not `within`. There is no tolerance.
- **Which side of a line a point is on is calculated exactly,** with more digits where the usual ones do not say. Otherwise neighbors that touch would sometimes overlap.
- **Meters are on a sphere.** That is up to 0.5% off, and the ellipsoid would be slower and more code.
- **No dependency.** JSTS and Turf have these tests, but work with objects and not with WKB.

In a built application, with 100,000 polygons of 12 points, in milliseconds with the message to the worker and back. The area is a star with 50,000 positions:

| Query                                 | Found  | Chromium | Firefox |
| ------------------------------------- | ------ | -------- | ------- |
| `intersects`, a circle of 0.1 degrees | 847    | 3        | 3       |
| `intersects`, a circle of 0.4 degrees | 12,708 | 37       | 54      |
| `intersects`, the area                | 32,546 | 216      | 338     |
| `within`, the area                    | 24,885 | 358      | 592     |
| `contains`, a point                   | 1      | 0.2      | under 1 |
| `dwithin`, 10 km                      | 1,104  | 5        | 5       |

An image waits about 5 ms in Chromium and 11 in Firefox while a long query runs. With the area, single ones waited up to 40 and 290.

Not measured: WebKit, phones, and features that have many positions themselves.
