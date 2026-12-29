# Introduction

map-worker is a map server that runs in a web worker of your page. You write a plugin that draws,
and ask for images as if there were a server: tiles as XYZ or WMTS, or any area as WMS.

It is for maps that draw a lot themselves, such as hundreds of thousands of polygons:

- **The page stays responsive,** since all drawing is in the worker.
- **What was drawn once is there at once.** Finished images are kept up to a memory limit, and
  going back to a place, a zoom level or a projection takes them from there.
- **What is not needed any more is not drawn.** A request can be aborted when the map moves on.

It makes no requests to map servers on the web, and it does not show a map. That is up to a map
library, such as Leaflet or OpenLayers.

## The parts

- A **`MapWorker`** is the worker, seen from the page.
- A **layer plugin** is a module of yours that draws layers. It gets a CRS, a box and a size in
  pixels, and does not know who asked. There is one already for GeoJSON, in
  [`features`](/packages/features), for KML and KMZ files in
  [`kml`](/packages/kml), for shapefiles in [`shapefile`](/packages/shapefile), for GPX files in
  [`gpx`](/packages/gpx), for the weather for aviation in [`avwx`](/packages/avwx), for
  aeronautical data in [`aixm`](/packages/aixm), and for public alerts in
  [`cap-alerts`](/packages/cap-alerts). [`sld`](/packages/sld) reads map styles in SLD for some of
  them. For one of your own, [`toolkit`](/packages/toolkit) has what they have in common.
- A **protocol** is how images are asked for: [`xyz()`](/packages/xyz), [`wmts()`](/packages/wmts)
  or [`wms()`](/packages/wms) for maps, and [`view()`](/packages/view) for the view of a 3D globe.

A plugin is loaded once, so its data is in memory once. Its layers can be in several protocols at
the same time, such as tiles as XYZ and clicks as WMS, and all of them share one cache.

## Which protocol

|                         | [XYZ](/packages/xyz)     | [WMTS](/packages/wmts)     | [WMS](/packages/wms)       |
| ----------------------- | ------------------------ | -------------------------- | -------------------------- |
| What you ask for        | A tile of a grid         | A tile of a grid           | Any box, in any size       |
| What is at a pixel      | No: use WMTS or WMS      | Yes, with `getFeatureInfo` | Yes, with `getFeatureInfo` |
| A list of what there is | No                       | Yes, with capabilities     | Yes, with capabilities     |
| Layers in several CRSs  | One client for each grid | One client for all         | One client for all         |

All of them draw with the same plugins and are equally fast.

For what has a height on a 3D globe, there is [`view()`](/packages/view). It draws the whole screen
for a camera, so its plugins find the pixels in another way, and its images are not cached.

For the features of a layer, and not an image of them, there is [`wfs()`](/packages/wfs).

[Getting started](/guide/getting-started) has a whole example.
