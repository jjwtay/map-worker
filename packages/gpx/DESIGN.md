# Design of `@map-worker/gpx`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it. The tracks of the measurements are made up: one position each second, with elevation, time, heart rate and cadence, as a sports watch writes them.

## What it is for

A few small files work without it, with `toGeoJson` of `@gpx-ts/geojson` and `features`. This package is for many files and long tracks: it reads them without stopping the map, draws only the positions that can be seen, and has the numbers and the profile of each track.

**A layer has any number of files,** other than in `kml`. A KML file is a map by itself, but a GPX file is mostly one activity, and people have hundreds.

## Reading

- **Files are read in pieces,** with `parseGpxStream` of `gpx-ts`. As a whole, 36,000 positions held up the worker for 447 ms in Node.js, and 200,000 for 3 seconds. In pieces, 36,000 took 574 ms, and none longer than 18.
- **Several files share their turns,** 4 at the same time, so that images do not wait for them.

300 files of one hour, 341 MB in all:

|                                         | Chromium | Firefox | WebKit |
| --------------------------------------- | -------- | ------- | ------ |
| The first one is loaded, in ms          | 371      | 457     | 346    |
| All are loaded, in seconds              | 13       | 39      | 17     |
| A message waits meanwhile, median in ms | 12       | 13      | 15     |
| An image of all from far away, in ms    | 13       | 18      | 41     |
| An image with all of them close, in ms  | 113      | 133     | 192    |

## Drawing

An image of 256 by 256 pixels, in milliseconds. "Seen" leaves out positions that are less than half a pixel from the one before:

| Tracks                   | Positions | Chromium | Firefox | WebKit |
| ------------------------ | --------- | -------- | ------- | ------ |
| 1, from far away         | 36,000    | 31       | 35      | 189    |
| 1, from far away, seen   | 766       | 1        | 3       | 11     |
| 300, from far away       | 1,080,000 | 457      | 562     | 1,513  |
| 300, from far away, seen | 23,564    | 14       | 18      | 26     |

A map has some 10 to 25 images, so 300 tracks would take many seconds without this.

## Fields

- **`gain` and `loss` leave out changes below 3 meters.** GPS varies by some meters when nothing moves, which adds up to a climb that nobody made. `gpx-ts` advises 3 to 5.
- **The values of each position are no field.** For 36,000 positions they are 1.2 MB of JSON. The request `profile` has them.

## The profile

- **`most` keeps the highest and the lowest of each value,** and the others follow the elevation.
- **They are typed arrays,** which take little memory and are quick to send.
- **They have the longitude and latitude,** so that the page can show on the map what is under the pointer in the chart.

In milliseconds, for a track with four values:

| Positions | Asked for | Chromium | Firefox | WebKit |
| --------- | --------- | -------- | ------- | ------ |
| 3,600     | 500       | 0.9      | 1       | 1      |
| 200,000   | 1,000     | 18       | 14      | 10     |
| 200,000   | all       | 99       | 74      | 47     |

## Privacy

Tracks show where people live. So nothing leaves the browser: files that are dropped are only read by the worker, and links in a file are never loaded.

## Left out

- **[Coloring a line by its values](https://github.com/jjwtay/map-worker/issues/95),** such as speed or heart rate.
- **Editing and writing GPX.** `features` with `@gpx-ts/geojson` does that for small files.
- **Symbols of waypoints.** GPX has only their names, such as `Flag, Blue`, and each program has images of its own.
- **Zips, and FIT and TCX files,** which exports of Garmin and Strava have as well.
- **Saving in the browser.** The application can keep the files.
