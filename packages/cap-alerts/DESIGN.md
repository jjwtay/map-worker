# Design of `@map-worker/cap-alerts`

Why the package is as it is, and what was measured. [The README](README.md) says how to use it.

## Loading

- **One feed is one layer.**
- **Every 2 minutes, and never more than once a minute.** A warning of a tornado is short, so the 5 minutes of `avwx` are too long.
- **The feed first, then the alerts that are new.** A feed only has links, so each alert is a request. A feed that has whole alerts needs no more.
- **Alerts are shown as they come,** in groups, since the first loading takes long.
- **6 at once, and after 6 failures in a row the server is not asked for the others** until the next loading. More is faster, but not safe: see below.

On December 28, 2026, the National Weather Service (NWS) had 713 alerts. Loading all of them took 61 seconds in Chromium and 60 in Firefox. The first were there after 3, and no image of the map took longer than 84 ms meanwhile. Nearly all of it is waiting for answers:

| At once | 100 alerts | All 713, estimated |
| ------- | ---------- | ------------------ |
| 6       | 8.5 s      | 61 s               |
| 12      | 4.1 s      | 29 s               |
| 24      | 2.5 s      | 18 s               |

All 713 with 24 at once, in two browsers, worked once. A few minutes later, NWS refused 207 and 79 of them, and then blocked the address. Which rate it allows is not known.

Other agencies do not let a page load their feeds: MeteoAlarm, GDACS and Canada need a `proxy` or a `fetcher`.

## What is shown

- **Only alerts in force:** no tests, exercises, drafts, cancellations and all clears.
- **Only alerts that the feed has now.** One that was canceled can be gone from the feed together with its cancellation, and would otherwise stay until its end. For an agency whose feed drops alerts that are still in force, they are missing here.
- **When loading fails, the old alerts stay until they end,** or a day when they have no end.
- **An alert whose event begins later is shown at once.** It is in force, and `onset` says when it begins.

## Shapes for codes

606 of 715 alerts had no shape, only codes such as `MDC031`.

- **The shapes come from one file that the application has.** They belong to the agencies, and change.
- **They are not loaded from the agency one by one.** The alerts of one evening named 954 zones, which are as many requests and 13 MB.
- **One kind of code for each layer,** since an alert of NWS has the same area as `SAME` and as `UGC`.
- **An alert without a shape is never lost silently.** The status counts them, and WFS gives them with `null` as their geometry.

The zones are very detailed, so the file has fewer positions. The mean of 60 zones:

| Largest error | Positions for each zone | With gzip |
| ------------- | ----------------------- | --------- |
| None          | 1,123                   | 7.7 kB    |
| 0.002°        | 200                     | 0.8 kB    |
| 0.005°        | 86                      | 0.4 kB    |
| 0.01°         | 45                      | 0.2 kB    |

The script that makes the file of the demo allows 0.005°. It keeps the borders of neighbors the same, so there are no gaps between them.

## The demo

Its alerts are made up, and it says so. NWS blocks who asks for too much, and each visitor would ask for hundreds. So it asks no agency for anything.

## Left out

- **Signatures.** `cap-alerts-ts` keeps them and does not check them.
- **Messages to people,** such as for a place. WFS has what an application needs for it.
- **Alerts of the past,** and saving them.
- **Several feeds in one layer,** such as all countries of MeteoAlarm.
- **The GeoJSON of NWS.** It is one file with all alerts, but no CAP, and no other agency has it.
