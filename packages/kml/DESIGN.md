# Design of `@map-worker/kml`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it.

## Files

- **Each file is one layer.** The folders in it are not layers, as a file can have thousands. The page asks for the nodes that it shows, so a tree with 20,000 placemarks in a folder only needs the 20 or so that can be seen.
- **It is read in pieces,** and on the map while it loads.
- **`status` is an event and a request,** so a page that listens too late can still ask.
- **It has 79 kB with gzip,** with its parsers. Only the worker loads it.

## Fields for WFS

Each value of `ExtendedData` is a field of its own. Names and types are hard to change later, so these are the reasons:

- **The types are those of a `Schema`.** Without one the field is text, since guessing numbers would turn a postal code such as `01234` into 1234.
- **`node`, `name` and `description` are the same in every file.** Data with one of these names gets `data.` in front, whether the placemark has a name or not. So a name never depends on what else is in the file.
- **What KML itself says has `kml.` in front,** since files of cities often have data that is called `address`.
- **The type of a field never changes,** as a query can have used it. What does not fit later is `null`, and a problem in the status.
- **Fields are added while the file loads,** so that queries work from the start.
- **There are up to 1000.** A file with another name in each placemark would fill the memory.
- **A placemark with several kinds of geometry is several features,** since the core has no `GeometryCollection`.
- **It costs no time that can be seen:** San Francisco loads in 31.6 seconds, where it was 31.1.

## Network links

- **What a link loads belongs to the file that has it:** the same layer, the same tree and the same fields. A link that fails is no failure of the file.
- **There are limits,** and `networkLinks: false` turns links off, since a file of a stranger can make the browser load others.
- **A refresh replaces all in one step.** Nodes with the same name in the same folder keep their numbers, so that what is open, hidden or selected stays.

### Regions

- **Drawing depends on the scale only,** and loading also on the area. An image that asked whether the region is in it would cut the shapes that reach out of it.
- **What was loaded stays,** up to 1000 files, since a screen of 3840 by 2160 pixels can need about 700. The images that are there stay right without them.
- **Only an image says what is needed.** So a link that is to be loaded again makes the images of its region outdated.

It was tried with [an aerial photo of Google](http://mw1.google.com/mw-earth-vectordb/kml-samples/mv-doqq.kml) that is split into more than 900 files, in Chromium. Going from zoom 12 to 15 loads 141 files and 141 images in 8.1 seconds, and going back to a place that was loaded takes 0.2. On a map of 3840 by 2160 pixels, zoom 16 needs 594 more files, which takes 47 seconds.

## What was measured

The buildings of San Francisco, 177,023 polygons, in Chromium: loading takes 31 seconds. The first view at zoom 16 is there after 0.3 seconds, with 25 images of 14,340 shapes in all, and a move to a new area after 0.03.

What the store takes of that, in milliseconds in Node.js:

| File                       | Placemarks | Reading the file | The store | With a field for each value |
| -------------------------- | ---------- | ---------------- | --------- | --------------------------- |
| Earthquakes of 2025        | 18,271     | 1,400            | 68        | 66                          |
| Zoning of Chicago          | 15,051     | 2,700            | 131       | 187                         |
| Census blocks of New York  | 37,588     | 2,800            | 211       | 230                         |
| Buildings of San Francisco | 177,023    | 29,000           | 1,425     | 2,342                       |

## Left out

- **Labels,** which come [for all layers](https://github.com/jjwtay/map-worker/issues/87).
- **Editing and writing KML.** An edit would have to keep all that the plugin does not know.
- **Heights, 3D models, tours, and overlays of the screen.**
- **A legend.** Each placemark can have a style of its own, and none has a title. The tree shows more.
- **Links that send what is on the map to a server** (`onStop`), and changes to loaded files in `NetworkLinkControl`.
- **Saving in the browser.** The application can keep the file.
