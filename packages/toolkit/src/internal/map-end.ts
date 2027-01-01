/** Where a map ends that shows each place once, such as one of the earth from space. */
import type { CircleEdge, MapEdge, MeridianEdge } from "@mapez/geometry";
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Position } from "../projection-types.js";
import { RADIANS } from "./cylindrical.js";
import { projectionOf } from "./projection.js";
import type { DrawingView } from "./view.js";

const AROUND = 360;
const WORLD: BoundingBox = [-180, -90, 180, 90];
/** What is this far beyond a circle is still on it, in degrees. Shapes are cut there up to a tenth of that. */
const TOLERANCE = 1e-5;

/** Where a map ends. */
export interface MapEnd {
  readonly edge: MapEdge;
  /** Whether a place is on the map, or at its edge. */
  readonly has: (longitude: number, latitude: number) => boolean;
  /** Whether something in a box of degrees can go over the edge, or is beyond it. */
  readonly isReachedBy: (box: BoundingBox) => boolean;
}

const sine = (degrees: number): number => Math.sin(degrees * RADIANS);
const cosine = (degrees: number): number => Math.cos(degrees * RADIANS);

function circleEnd(edge: CircleEdge): MapEnd {
  const { center, radius } = edge;
  const [up, along] = [sine(center.lat), cosine(center.lat)];
  const least = cosine(radius + TOLERANCE);
  /** The cosine of how far the farthest place in a box is from the middle. */
  const farthestIn = ([west, south, east, north]: BoundingBox): number => {
    const opposite = center.lng + AROUND / 2;
    const isOpposite =
      opposite + AROUND * Math.ceil((west - opposite) / AROUND) <= east || east - west >= AROUND;
    const beside =
      along * (isOpposite ? -1 : Math.min(cosine(west - center.lng), cosine(east - center.lng)));
    const at = (latitude: number): number => up * sine(latitude) + beside * cosine(latitude);
    // Along a meridian, it is the farthest at one end, or opposite of where it is the nearest.
    const nearest = Math.atan2(up, beside) / RADIANS;
    const turned = nearest > 0 ? nearest - 180 : nearest + 180;
    return turned >= south && turned <= north ? at(turned) : Math.min(at(south), at(north));
  };
  return {
    edge,
    has: (longitude, latitude) =>
      up * sine(latitude) + along * cosine(latitude) * cosine(longitude - center.lng) >= least,
    isReachedBy: (box) => farthestIn(box) < least,
  };
}

function meridianEnd(edge: MeridianEdge): MapEnd {
  // The map is from `first` to `last`, with the middle from -180 to 180.
  const last = edge.longitude - AROUND * (Math.ceil(edge.longitude / AROUND) - 1);
  const first = last - AROUND;
  const turnsOf = (longitude: number): number => (longitude - last) / AROUND;
  return {
    edge,
    has: () => true,
    isReachedBy: ([west, , east]) => {
      if (west >= first && east <= last) {
        return false;
      }
      const [from, to] = [turnsOf(west), turnsOf(east)];
      // A whole number is at the edge, where proj4 would put it on the wrong side.
      return Number.isInteger(from) || Math.floor(from) !== Math.floor(to) || Number.isInteger(to);
    },
  };
}

/** Knows where a map ends. */
export const mapEnd = (edge: MapEdge): MapEnd =>
  edge.type === "circle" ? circleEnd(edge) : meridianEnd(edge);

/** Where the map of an image ends, if shapes have to be cut there. */
export function mapEndOf(view: DrawingView): MapEnd | undefined {
  const { edge } = projectionOf(view);
  return edge && mapEnd(edge);
}

/** The box of degrees around all that is on a map. */
export function boxOfMap(edge: MapEdge): BoundingBox {
  if (edge.type === "meridian") {
    return WORLD;
  }
  const { center, radius } = edge;
  const [south, north] = [center.lat - radius, center.lat + radius];
  if (south <= -90 || north >= 90) {
    // All longitudes are around the pole that is on it.
    return [-180, Math.max(-90, south), 180, Math.min(90, north)];
  }
  const beside = Math.asin(sine(radius) / cosine(center.lat)) / RADIANS;
  const [west, east] = [center.lng - beside, center.lng + beside];
  return west < -180 || east > 180 ? [-180, south, 180, north] : [west, south, east, north];
}

/** Places all along the edge of a map, one for each degree. A meridian has none. */
export function placesAlong(edge: MapEdge): readonly Position[] {
  if (edge.type === "meridian") {
    return [];
  }
  const { center, radius } = edge;
  const [up, along] = [sine(center.lat), cosine(center.lat)];
  return Array.from({ length: AROUND }, (_, angle): Position => {
    const [x, y] = [sine(radius) * sine(angle), sine(radius) * cosine(angle)];
    const [out, high] = [along * cosine(radius) - up * y, up * cosine(radius) + along * y];
    return [
      center.lng + Math.atan2(x, out) / RADIANS,
      Math.atan2(high, Math.hypot(x, out)) / RADIANS,
    ];
  });
}
