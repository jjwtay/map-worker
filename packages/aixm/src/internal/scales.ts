/** From which scale each type is drawn, so that a whole country is not covered by the lights of runways. */

const EVERYWHERE = Number.POSITIVE_INFINITY;
/** Of what is on the ground of an airport. */
const AIRPORT = 100_000;
/** Of single lights, and all that is not here. */
const CLOSE = 25_000;

const LARGEST: ReadonlyMap<string, number> = new Map([
  ["Airspace", EVERYWHERE],
  ["AirportHeliport", 15_000_000],
  ["Navaid", 10_000_000],
  ["VOR", 10_000_000],
  ["DME", 10_000_000],
  ["TACAN", 10_000_000],
  ["NDB", 5_000_000],
  ["RouteSegment", 10_000_000],
  ["DesignatedPoint", 5_000_000],
  ["HoldingPattern", 1_000_000],
  ["VerticalStructure", 500_000],
  ["Localizer", 500_000],
  ["MarkerBeacon", 500_000],
  ["AeronauticalGroundLight", 500_000],
  ["RunwayElement", AIRPORT * 5],
  ["TaxiwayElement", AIRPORT],
  ["ApronElement", AIRPORT],
  ["TouchDownLiftOff", AIRPORT],
]);

/** The size of a pixel in meters, as the standards for maps have it. */
const PIXEL = 0.00028;

/** The scale denominator of a map where a pixel has so many meters. */
export const denominatorOf = (metersPerPixel: number): number => metersPerPixel / PIXEL;

/** The largest scale denominator at which a type is drawn. */
export const largestFor = (
  type: string,
  own: Readonly<Record<string, number>> | undefined,
): number =>
  own !== undefined && Object.hasOwn(own, type)
    ? (own[type] ?? CLOSE)
    : (LARGEST.get(type) ?? CLOSE);
