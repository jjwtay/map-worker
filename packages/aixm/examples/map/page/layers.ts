/**
 * The layers of the demo, the lowest first. Each has some of the types, from all files. No text covers
 * another one of its layer, so what lies on the same lines is in one, such as airways and routes.
 */
import type { AixmLayer } from "@map-worker/aixm";

export const LAYERS: readonly (AixmLayer & { readonly title: string })[] = [
  { name: "airspaces", title: "Airspaces and routes", types: ["Airspace", "RouteSegment"] },
  {
    name: "ground",
    title: "Runways, taxiways, aprons and obstacles",
    types: [
      "RunwayElement",
      "TaxiwayElement",
      "ApronElement",
      "VerticalStructure",
      // These have no place, but a NOTAM changes them.
      "Runway",
      "RunwayDirection",
      "Taxiway",
      "Apron",
    ],
  },
  {
    name: "points",
    title: "Airports, navaids and points",
    types: [
      "AirportHeliport",
      "Navaid",
      "VOR",
      "DME",
      "NDB",
      "TACAN",
      "MarkerBeacon",
      "Localizer",
      "DesignatedPoint",
      "HoldingPattern",
    ],
  },
];
