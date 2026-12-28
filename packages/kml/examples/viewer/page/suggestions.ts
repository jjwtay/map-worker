/** Files to try. The sizes are of 27 December 2026, and what is on the web can change. */
import type { KmlSource } from "./original.js";

export interface Suggestion {
  readonly name: string;
  readonly about: string;
  /** Who made it, and where it is from. */
  readonly credit: { readonly text: string; readonly url: string };
  readonly url: string;
  /** How much is downloaded. */
  readonly bytes: number;
  /** For an archive: how large its KML is. */
  readonly unpacked?: number;
  /** What is in it, such as `18,271 points`. */
  readonly content: string;
}

const city = (host: string, id: string): string =>
  `https://${host}/api/geospatial/${id}?method=export&format=KML`;

export const SMALL: readonly Suggestion[] = [
  {
    name: "Google's KML samples",
    about:
      "Folders, shared styles, style maps, and an overlay that is hidden at first. One image link is updated, since the old one is blocked",
    credit: { text: "Google, in libkml", url: "https://github.com/libkml/libkml" },
    url: "./google-samples.kmz",
    bytes: 78_729,
    content: "19 shapes, 1 overlay",
  },
  {
    name: "Kennedy Space Center",
    about: "A KMZ with a ground overlay and its image",
    credit: {
      text: "NASA, in Google's KML samples",
      url: "https://github.com/googlearchive/kml-samples",
    },
    url: "./kennedy-space-center.kmz",
    bytes: 167_183,
    content: "1 overlay",
  },
  {
    name: "Styles in another file",
    about: "A KMZ whose placemarks have styles from a second KML file in it",
    credit: { text: "made for this demo", url: "https://github.com/jjwtay/map-worker" },
    url: "./linked-styles.kmz",
    bytes: 1_037,
    content: "5 shapes",
  },
  {
    name: "Links to other files",
    about:
      "A KMZ that loads another file in it, which has a hidden one, and another once the map is close. One link leads back, and one leads nowhere",
    credit: { text: "made for this demo", url: "https://github.com/jjwtay/map-worker" },
    url: "./network-links.kmz",
    bytes: 1_690,
    content: "5 links",
  },
  {
    name: "Storm outlooks of the USA",
    about:
      "Where storms are expected in the next 8 days, each day in a file of its own. All but the first are hidden at first",
    credit: { text: "NOAA Storm Prediction Center", url: "https://www.spc.noaa.gov/gis/" },
    url: "https://www.spc.noaa.gov/products/outlook/SPC_outlooks.kml",
    bytes: 2_988,
    content: "8 links",
  },
  {
    name: "Earthquakes of this week",
    about:
      "Of magnitude 2.5 and more, from a link that refreshes each minute. A hidden one has the tectonic plates, which need a proxy",
    credit: {
      text: "USGS",
      url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/kml.php",
    },
    url: "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_week_age_link.kml",
    bytes: 889,
    content: "2 links",
  },
  {
    name: "Hurricane Ian",
    about: "The track of 2022, with folders for each kind of data",
    credit: { text: "NOAA National Hurricane Center", url: "https://www.nhc.noaa.gov/gis/" },
    url: "./hurricane-ian.kmz",
    bytes: 230_621,
    unpacked: 652_214,
    content: "107 shapes",
  },
  {
    name: "Neighborhoods of New York",
    about: "Detailed coastlines",
    credit: { text: "NYC Open Data", url: "https://data.cityofnewyork.us/d/9nt8-h7nd" },
    url: city("data.cityofnewyork.us", "9nt8-h7nd"),
    bytes: 4_640_968,
    content: "262 polygons",
  },
];

export const LARGE: readonly Suggestion[] = [
  {
    name: "Earthquakes of 2025",
    about: "All of magnitude 4 and more",
    credit: { text: "USGS", url: "https://earthquake.usgs.gov/fdsnws/event/1/" },
    url: "https://earthquake.usgs.gov/fdsnws/event/1/query?format=kml&starttime=2025-01-01&endtime=2025-12-31&minmagnitude=4&limit=20000",
    bytes: 17_902_516,
    content: "18,271 points",
  },
  {
    name: "Zoning of Chicago",
    about: "Every zoning district",
    credit: { text: "Chicago Data Portal", url: "https://data.cityofchicago.org/d/dj47-wfun" },
    url: city("data.cityofchicago.org", "dj47-wfun"),
    bytes: 51_579_885,
    content: "15,051 polygons",
  },
  {
    name: "Census blocks of New York",
    about: "The blocks of the census of 2020",
    credit: { text: "NYC Open Data", url: "https://data.cityofnewyork.us/d/wmsu-5muw" },
    url: city("data.cityofnewyork.us", "wmsu-5muw"),
    bytes: 47_560_997,
    content: "37,588 polygons",
  },
  {
    name: "Streets of New York",
    about: "The center line of every street",
    credit: { text: "NYC Open Data", url: "https://data.cityofnewyork.us/d/inkn-q76z" },
    url: city("data.cityofnewyork.us", "inkn-q76z"),
    bytes: 439_955_134,
    content: "122,368 lines",
  },
  {
    name: "Buildings of San Francisco",
    about: "The footprint of every building",
    credit: { text: "DataSF", url: "https://data.sf.gov/d/ynuv-fyni" },
    url: city("data.sf.gov", "ynuv-fyni"),
    bytes: 593_808_726,
    content: "177,023 polygons",
  },
];

/** Such as `48 MB`. */
export function sizeText(bytes: number): string {
  return bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1000))} KB`
    : `${(bytes / 1_000_000).toFixed(bytes < 10_000_000 ? 1 : 0)} MB`;
}

/** Such as `12 MB of 48 MB`. */
export function progressText(
  { bytes, total }: { readonly bytes: number; readonly total?: number },
  expected?: number,
): string {
  const all = total ?? expected;
  return all === undefined
    ? sizeText(bytes)
    : `${sizeText(bytes)} of ${sizeText(Math.max(bytes, all))}`;
}

export function sourceOf({ name, url, bytes }: Suggestion): KmlSource {
  return { title: name, data: new URL(url, document.baseURI).href, bytes };
}
