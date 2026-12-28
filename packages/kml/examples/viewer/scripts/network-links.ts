/**
 * Writes `public/network-links.kmz`: places in Amsterdam, roughly drawn, in files that link to each
 * other. Run it with `node` after a change.
 */
import { writeFileSync } from "node:fs";

import { fflateAdapter } from "@kml-ts/zip-adapter-fflate";

const kml = (content: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${content}</Document></kml>
`;

const link = (name: string, href: string, isShown = true): string =>
  `<NetworkLink><name>${name}</name><visibility>${isShown ? 1 : 0}</visibility><open>1</open><Link><href>${href}</href></Link></NetworkLink>`;

/** A link that is loaded once an area has some size on the map, in pixels. */
const nearby = (name: string, href: string, box: string, pixels: number): string =>
  `<NetworkLink><name>${name}</name><Region><LatLonAltBox>${box}</LatLonAltBox><Lod><minLodPixels>${pixels}</minLodPixels></Lod></Region><Link><href>${href}</href></Link></NetworkLink>`;

const point = (name: string, coordinates: string): string =>
  `<Placemark><name>${name}</name><Point><coordinates>${coordinates}</coordinates></Point></Placemark>`;
const line = (name: string, coordinates: string): string =>
  `<Placemark><name>${name}</name><styleUrl>#line</styleUrl><LineString><coordinates>${coordinates}</coordinates></LineString></Placemark>`;
const area = (name: string, coordinates: string): string =>
  `<Placemark><name>${name}</name><styleUrl>#area</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${coordinates}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;

const START = kml(`<name>Links to other files</name>
${link("Canals", "files/canals.kml")}
${nearby(
  "Bridges, once the map is close",
  "files/bridges.kml",
  "<north>52.385</north><south>52.355</south><east>4.925</east><west>4.865</west>",
  1000,
)}
${link("A file that is not there", "files/nowhere.kml")}`);

// The links of this file start from its own folder.
const CANALS =
  kml(`<Style id="line"><LineStyle><color>ffb46414</color><width>4</width></LineStyle></Style>
${line("Herengracht", "4.8895,52.3790 4.8860,52.3735 4.8880,52.3680 4.8945,52.3655 4.9010,52.3660")}
${line("Prinsengracht", "4.8870,52.3800 4.8825,52.3735 4.8845,52.3665 4.8930,52.3625 4.9030,52.3625")}
${link("Parks, which are hidden at first", "parks.kml", false)}
${link("Back to the start", "../doc.kml")}`);

const PARKS =
  kml(`<Style id="area"><LineStyle><color>ff2d6a1b</color><width>2</width></LineStyle><PolyStyle><color>8050af4c</color></PolyStyle></Style>
${area("Vondelpark", "4.8790,52.3615 4.8810,52.3600 4.8640,52.3545 4.8570,52.3565 4.8600,52.3590 4.8790,52.3615")}
${area("Oosterpark", "4.9180,52.3615 4.9245,52.3600 4.9225,52.3575 4.9160,52.3595 4.9180,52.3615")}`);

const BRIDGES = kml(`${point("Magere Brug", "4.9024,52.3636")}
${point("Blauwbrug", "4.9005,52.3672")}
${point("Torensluis", "4.8890,52.3746")}`);

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

writeFileSync(
  new URL("../public/network-links.kmz", import.meta.url),
  await fflateAdapter.write([
    { path: "doc.kml", bytes: bytes(START) },
    { path: "files/canals.kml", bytes: bytes(CANALS) },
    { path: "files/parks.kml", bytes: bytes(PARKS) },
    { path: "files/bridges.kml", bytes: bytes(BRIDGES) },
  ]),
);
