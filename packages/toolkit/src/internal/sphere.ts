/** Distances in meters, on a sphere with the mean radius of the earth. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Edge } from "./edges.js";

const RADIUS = 6_371_008.8;
const RADIAN = 180 / Math.PI;
/** So that nothing is missed by rounding. */
const MORE = 1 + 1e-9;

/** The difference between two longitudes, the short way around. */
function turned(degrees: number): number {
  return degrees - 360 * Math.round(degrees / 360);
}

/** The distance between two latitudes with so many degrees of longitude between them. */
function distance(from: number, to: number, longitudes: number): number {
  const [a, b] = [from / RADIAN, to / RADIAN];
  const root =
    Math.sin((b - a) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(longitudes / RADIAN / 2) ** 2;
  return 2 * RADIUS * Math.asin(Math.min(1, Math.sqrt(root)));
}

/** The distance from a position to the nearest place of an edge, which is found on a plane. */
function toEdge(x: number, y: number, { ax, ay, bx, by }: Edge): number {
  const west = turned(ax - x);
  const [width, height] = [bx - ax, by - ay];
  let along = 0;
  if (width !== 0 || height !== 0) {
    let latitude = y;
    // The second time with a plane that fits what is between the two.
    for (let time = 0; time < 2; time += 1) {
      const scale = Math.cos(latitude / RADIAN) ** 2;
      const length = width * width * scale + height * height;
      const nearest = length === 0 ? 0 : -(west * width * scale + (ay - y) * height) / length;
      along = Math.max(0, Math.min(1, nearest));
      latitude = (y + ay + along * height) / 2;
    }
  }
  return distance(y, ay + along * height, west + along * width);
}

/** Whether two edges that do not meet are at most so far from each other. */
export function areNear(a: Edge, b: Edge, meters: number): boolean {
  return (
    toEdge(a.ax, a.ay, b) <= meters ||
    toEdge(a.bx, a.by, b) <= meters ||
    toEdge(b.ax, b.ay, a) <= meters ||
    toEdge(b.bx, b.by, a) <= meters
  );
}

/** By how many degrees a box has to grow, so that all that is so near to it touches it. */
export function marginsOf(
  [, south, , north]: BoundingBox,
  meters: number,
): readonly [longitude: number, latitude: number] {
  const angle = (meters / RADIUS) * MORE;
  const latitude = angle * RADIAN * MORE;
  const furthest = Math.max(Math.abs(south), Math.abs(north));
  if (furthest + latitude >= 90) {
    // It has a pole in it, where all longitudes are near each other.
    return [Infinity, latitude];
  }
  const sine = Math.sin(angle) / Math.cos(furthest / RADIAN);
  return [Math.asin(Math.min(1, sine)) * RADIAN * MORE, latitude];
}
