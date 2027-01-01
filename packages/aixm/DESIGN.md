# Design of `@map-worker/aixm`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it. The data of the measurements is [Donlon](https://github.com/aixm/Donlon_2025), a country that EUROCONTROL and the FAA made up for tests.

## Files and layers

- **Files belong to the plugin, and layers choose types.** One file has everything, and links go from one to another.
- **`show` hides a single file,** such as a NOTAM, without a layer for each.
- **All three versions of AIXM are read,** since a page mostly does not know what it gets. The parsers know the whole schema, which makes 273 kB with gzip. Without AIXM 5.2 it was some 110 kB less.

## Reading

- **Files are read in pieces,** with `parseAixmStream` of `aixm-ts`.
- **The state at a date comes from all pieces and files together.** The baseline of a feature and a temporary change to it can be in different ones, and the old state would then look like the current one, without a report. So everything is collected by the identifier of the feature first.
- **The text stays in memory,** to read again what a NOTAM or another date changes. The objects of the parser need far more: 473 MB for 49 MB of XML.

|                               | Chromium | Firefox | WebKit |
| ----------------------------- | -------- | ------- | ------ |
| Donlon, 11.6 MB, in seconds   | 1.0      | 2.0     | 0.8    |
| The longest piece, in ms      | 23       | 46      | 77     |
| 49.3 MB, in seconds           | 3.6      | 4.7     | 5.2    |
| The longest piece of it in ms | 24       | 45      | 269    |

## Time

- **A digital NOTAM is a file like any other,** also when it comes before what it changes.
- **What is temporary is marked,** in a color that charts do not have. A VOR that is out of service has the same symbol as before.
- **Some changes have no place.** The closure of a runway is a change of its direction, which has no geometry, so the surface of the runway is marked.
- **Schedules are not evaluated,** since `aixm-ts` does not. The feature has them as text.

The 78 examples of NOTAMs for Donlon could all be read. All but two change a feature of it or add one. Whether each state is right was only looked at for a few.

## Drawing

- **The symbols are those of `@aixm-ts/symbols`.** In Donlon, everything with a geometry that charts have a symbol for gets one. They have the icons of the AIXM team, which are under the BSD 3-Clause License.
- **What a point looks like depends on the routes over it,** so it is found again when a file is added.
- **Each type has the scale from which it is shown.** Otherwise all 5,102 features are on top of each other.
- **Slanted lines along the edge of an area need its whole ring,** or they do not meet between two images. For the 46 areas of Donlon that took 27 ms at zoom 10 and 3,678 at zoom 17. So `edgePath` of `aixm-ts` got the box that can be seen: it leaves out what is outside, but counts from the beginning of the ring.
- **Where a map ends, a ring becomes open parts.** `edgePath` finds the inside from the direction of a closed ring, and a part closed by a straight line can have the other one. So the direction comes from the whole ring in degrees.

## The files of the FAA

They are the first of a real country. All four of `aixm5.1.zip` were loaded in the demo, in the three browsers at the same time, and only the airports in Chromium alone:

| File             | Features | Chromium | Firefox | WebKit  |
| ---------------- | -------- | -------- | ------- | ------- |
| Weather stations | 7,589    | 1.6 s    | 2.6 s   | 2.6 s   |
| Navaids          | 24,490   | 6.8 s    | 11.5 s  | 10.1 s  |
| Airways          | 35,134   | 8.8 s    | 15.9 s  | 13.6 s  |
| Airports, 722 MB | 307,505  | 47.5 s   | 111.5 s | 111.9 s |

- **The airports need 2.8 to 3 GB of memory,** for all of the browser. The page was never blocked for more than 64 ms, with any of the files.
- **3,251 glide paths of the airports have an empty position** in the file. They are there without a place, and count as `problems`.
- **What is left** is in [the issue](https://github.com/jjwtay/map-worker/issues/96). The 15,875 segments of the airways have no line, for which `toGeoJson` has the option `segmentLines`. The airways repeat their points, such as `FALLZ` four times, and without a UUID nothing says that they are the same, so each has its label. `aixm-ts` has no symbol for weather stations.

## Left out

- **Instrument procedures,** for which `aixm-ts` has no symbols.
- **Airspaces that are made of others,** and parts of a border between two countries as an edge. They need the geometry of the others, which `aixm-ts` does not compute.
- **Heights in 3D,** and writing AIXM.
