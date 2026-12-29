# Demos

They run in your browser, with all of the maps drawn in a web worker.

- <a href="./kml/" target="_self">KML files</a>: opens KML and KMZ files, your own or some to try, as a map and a tree. It uses [`@map-worker/kml`](/packages/kml). Your files stay on your computer.
- <a href="./avwx/" target="_self">Aviation weather</a>: the latest SIGMETs, G-AIRMETs, METARs and PIREPs. It uses [`@map-worker/avwx`](/packages/avwx). **It is not official, and it does not replace a weather briefing.**
- <a href="./shapefile/" target="_self">Shapefiles</a>: the countries in several sets of colors, or in those of a map style in SLD of your own, the coast and the roads of the world, of which only the parts that the map needs are read, and your own files. It uses [`@map-worker/shapefile`](/packages/shapefile). Your files stay on your computer.
- <a href="./cap-alerts/" target="_self">Public alerts</a>: weather warnings of the United States, with a legend and what each says. It uses [`@map-worker/cap-alerts`](/packages/cap-alerts). **The alerts are made up, and none of them is real.**
- <a href="./gpx/" target="_self">GPX tracks</a>: a list of tracks with their length and climb, and the elevation and heart rate along each. It uses [`@map-worker/gpx`](/packages/gpx). The tracks are made up. Your own files stay on your computer.
- <a href="./aixm/" target="_self">Aeronautical data</a>: airspaces, routes, navaids and airports as on charts, and NOTAMs that change them for a time. It uses [`@map-worker/aixm`](/packages/aixm). **It is not for navigation, and the country is made up.** The data comes from GitHub. Your own files stay on your computer.

The Aviation Weather Center does not allow requests of other sites, so its reports come through a public proxy, [proxy.cors.dev](https://proxy.cors.dev/). It is not ours, sees the requests, and can stop at any time.

The demos are from the latest code, which can be ahead of the packages on npm. Their sources are in the repository: [KML files](https://github.com/jjwtay/map-worker/tree/main/packages/kml/examples/viewer), [aviation weather](https://github.com/jjwtay/map-worker/tree/main/packages/avwx/examples/map), [shapefiles](https://github.com/jjwtay/map-worker/tree/main/packages/shapefile/examples/map), [public alerts](https://github.com/jjwtay/map-worker/tree/main/packages/cap-alerts/examples/map), [GPX tracks](https://github.com/jjwtay/map-worker/tree/main/packages/gpx/examples/map), [aeronautical data](https://github.com/jjwtay/map-worker/tree/main/packages/aixm/examples/map).
