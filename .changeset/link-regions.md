---
"@map-worker/kml": minor
---

Network links with a `Region` are loaded once their area is on the map and large enough there, so that files which are split into thousands work. Before, they waited until they were shown with the request `show`. Folders, placemarks and overlays with a `Region` are only drawn at the scales that it says. The `bbox` of a file has the regions of its links in it, so that the map can go there before they are loaded. Files and images that arrive soon after each other are drawn together, so the map is not drawn again for each.
