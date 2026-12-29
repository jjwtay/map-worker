---
layout: home

hero:
  name: map-worker
  text: A map server in a web worker
  tagline: Your plugins draw the map off the main thread, and what was drawn once comes from a cache.
  image:
    src: /logo.svg
    alt: A map pin in a hard hat, painting a stack of map layers
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: View on GitHub
      link: https://github.com/jjwtay/map-worker

features:
  - title: Plugins and one cache
    details: A plugin says what layers it has, and draws them. The worker does the rest, such as loading, stacking, caching and cancelling.
    link: /packages/core
    linkText: "@map-worker/core"
  - title: XYZ tiles
    details: Tiles for any map library, in web mercator, the polar grids of NASA GIBS, or a grid of your own.
    link: /packages/xyz
    linkText: "@map-worker/xyz"
  - title: WMTS
    details: Tiles in several grids at once, capabilities, and what is at a pixel.
    link: /packages/wmts
    linkText: "@map-worker/wmts"
  - title: WMS
    details: Maps of any area and size, capabilities, and what is at a pixel.
    link: /packages/wms
    linkText: "@map-worker/wms"
  - title: WFS
    details: The features themselves, by box, condition and page, for tables, search and export, and transactions that edit them.
    link: /packages/wfs
    linkText: "@map-worker/wfs"
  - title: Features
    details: Polygons, lines and points from GeoJSON, drawn and kept in the worker, without a plugin of your own.
    link: /packages/features
    linkText: "@map-worker/features"
  - title: KML
    details: KML and KMZ files, read and drawn in the worker with their icons, styles and ground overlays, also very large ones.
    link: /packages/kml
    linkText: "@map-worker/kml"
  - title: Aviation weather
    details: SIGMETs, G-AIRMETs, PIREPs and METARs, loaded, kept up to date and drawn in the worker.
    link: /packages/avwx
    linkText: "@map-worker/avwx"
  - title: Shapefiles
    details: Shapefiles of any size, of which the worker reads only the parts that the map needs, and draws them by rules.
    link: /packages/shapefile
    linkText: "@map-worker/shapefile"
  - title: Public alerts
    details: Weather warnings and other alerts of agencies (CAP), loaded, kept up to date and drawn in the worker.
    link: /packages/cap-alerts
    linkText: "@map-worker/cap-alerts"
  - title: GPX tracks
    details: Tracks, routes and waypoints of watches and phones, read and drawn in the worker, with their length, climb and profile.
    link: /packages/gpx
    linkText: "@map-worker/gpx"
  - title: Aeronautical data
    details: Airspaces, routes, navaids and airports in AIXM, drawn as on charts, with the NOTAMs that change them.
    link: /packages/aixm
    linkText: "@map-worker/aixm"
  - title: Map styles
    details: Styles in SLD, as GeoServer and QGIS write them, for the layers with features and shapefiles.
    link: /packages/sld
    linkText: "@map-worker/sld"
  - title: Toolkit
    details: Drawing, stores for features, and data that is loaded again, for layer plugins of your own.
    link: /packages/toolkit
    linkText: "@map-worker/toolkit"
  - title: 3D views
    details: Images of the whole screen for the camera of any globe, for what has a height.
    link: /packages/view
    linkText: "@map-worker/view"
---
