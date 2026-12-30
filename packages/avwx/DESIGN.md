# Design of `@map-worker/avwx`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it.

## Loading

It loads the cache files of the Aviation Weather Center (AWC), which have all current reports. AWC asks to use them for more than 400. On December 28, 2026, with the times in Node.js:

| File     | Download | XML      | Features | Parsing | To GeoJSON |
| -------- | -------- | -------- | -------- | ------- | ---------- |
| METAR    | 352 kB   | 3,818 kB | 5,226    | 111 ms  | 30 ms      |
| PIREP    | 111 kB   | 822 kB   | 1,597    | 18 ms   | 3 ms       |
| G-AIRMET | 57 kB    | 572 kB   | 267      | 16 ms   | 3 ms       |
| SIGMET   | 27 kB    | 216 kB   | 116      | 6 ms    | 1 ms       |

- **Every 5 minutes, and never more than once a minute,** as AWC writes the files that often.
- **A file is only parsed when its bytes are not the same as before,** and the map is only drawn again when a report is different. Then all images of the layer are, since the texts of other reports can move.
- **Parsing is one step that cannot be stopped.** For METARs, no image is drawn for a tenth of a second or so.
- **The files have gzip that `fetch` does not unpack.** A proxy may do that on its way, so the first two bytes say what it is, and not the headers.
- **`init` does not wait for the weather,** so the map is there at once.
- **PIREPs and METARs go two hours after they were seen.** The files had those of the last 90 minutes, so that is only for when nothing can be loaded.
- **The package names no proxy.** The application has to choose one.

## G-AIRMETs

They are snapshots, each for one moment, three hours apart. Drawn together, they would cover each other. So the latest one is drawn that is not after now.

## METARs

A station plot is up to 160 pixels wide, and 5,226 of them would cover each other. How many are left on the whole earth when none may touch another:

| Zoom | 160 pixels | 80 pixels |
| ---- | ---------- | --------- |
| 3    | 41         | 102       |
| 5    | 277        | 653       |
| 7    | 1,371      | 2,480     |
| 9    | 3,742      | 4,697     |

- **Each has a room of 110 by 80 pixels,** a bit more than its texts. Its wind barb can reach further. On maps where north is not up, only the barb turns.
- **Stations that send TAFs go first,** since those are mostly the larger airports. Then all go by their names, so that a refresh does not show others. The file with all stations says which send TAFs. It is loaded once a day, as AWC writes it.

## PIREPs

- **They are not thinned.** A severe one that is not shown is worse than two that overlap, and the more severe ones are on top.
- **Those without turbulence and icing are left out:** 1,300 of the 1,597. `plainReports` asks for them.
- **All of them have 20 images together,** so each is drawn once and then copied. Each station plot is its own, and is drawn directly.

## Areas

- **The text of an area has several places,** which are found for the whole area and not for the part in a tile. The smallest areas go first. One without room is left out until the map is closer.
- **Dashes start at the first position of the ring,** also when that is far outside of the image, so that they fit from tile to tile.
- **The edge along 180 degrees is not drawn,** where an area was split. It is not part of the hazard. The toolkit does it, for all plugins.

## Clicks and WFS

- **The fields are known from the start,** with the unit in their name, such as `windSpeedKt`. Lists are JSON as text, since the core has no lists.
- **The legend is the same whatever is loaded,** as the layers have fixed meanings.

## Left out

- **TAFs and IWXXM.** `@avwx-ts/symbols` can draw them. TAFs need a choice of the time, which a request of the core has already.
- **What AWC does not have as XML,** such as center weather advisories and winds aloft.
- **Radar and satellite images.** They are images already, and other servers have them.
- **Reports of earlier hours,** and alerts such as for a SIGMET on a route.
