/**
 * Writes `public/linked-styles.kmz`: three parks and two paths in Paris, roughly drawn, whose
 * styles are in another KML file of the archive. Run it with `node` after a change.
 */
import { writeFileSync } from "node:fs";

import { fflateAdapter } from "@kml-ts/zip-adapter-fflate";

const kml = (content: string): string => `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${content}</Document></kml>
`;

const style = (id: string, line: string, width: number, area: string): string =>
  `<Style id="${id}"><LineStyle><color>${line}</color><width>${width}</width></LineStyle><PolyStyle><color>${area}</color></PolyStyle></Style>`;

const styleMap = (id: string): string =>
  `<StyleMap id="${id}"><Pair><key>normal</key><styleUrl>#${id}-normal</styleUrl></Pair><Pair><key>highlight</key><styleUrl>#${id}-highlight</styleUrl></Pair></StyleMap>`;

const STYLES = kml(
  style("park-normal", "ff2d6a1b", 2, "8050af4c") +
    style("park-highlight", "ff00a5ff", 5, "a000d7ff") +
    styleMap("park") +
    style("path-normal", "ff9b30a0", 4, "00ffffff") +
    style("path-highlight", "ff0000ff", 8, "00ffffff") +
    styleMap("path"),
);

const area = (name: string, coordinates: string, own = ""): string =>
  `<Placemark><name>${name}</name><styleUrl>styles/shared.kml#park</styleUrl>${own}<Polygon><outerBoundaryIs><LinearRing><coordinates>${coordinates}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>`;
const path = (name: string, coordinates: string): string =>
  `<Placemark><name>${name}</name><styleUrl>styles/shared.kml#path</styleUrl><LineString><coordinates>${coordinates}</coordinates></LineString></Placemark>`;

const DOCUMENT = kml(`<name>Linked styles</name>
<Folder><name>Parks</name><open>1</open>
${area("Tuileries", "2.3225,48.8655 2.3305,48.8628 2.3292,48.8612 2.3208,48.8640 2.3225,48.8655")}
${area("Luxembourg", "2.3325,48.8485 2.3395,48.8478 2.3385,48.8440 2.3345,48.8440 2.3322,48.8462 2.3325,48.8485")}
${area(
  "Jardin des Plantes (red line of its own)",
  "2.3560,48.8445 2.3645,48.8455 2.3655,48.8440 2.3572,48.8412 2.3560,48.8445",
  "<Style><LineStyle><color>ff0000ff</color></LineStyle></Style>",
)}
</Folder>
<Folder><name>Paths</name><open>1</open>
${path("From the Tuileries to the Luxembourg", "2.3300,48.8620 2.3340,48.8580 2.3370,48.8530 2.3372,48.8480")}
${path("From the Luxembourg to the Jardin des Plantes", "2.3390,48.8460 2.3450,48.8450 2.3520,48.8440 2.3565,48.8435")}
</Folder>`);

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

writeFileSync(
  new URL("../public/linked-styles.kmz", import.meta.url),
  await fflateAdapter.write([
    { path: "doc.kml", bytes: bytes(DOCUMENT) },
    { path: "styles/shared.kml", bytes: bytes(STYLES) },
  ]),
);
