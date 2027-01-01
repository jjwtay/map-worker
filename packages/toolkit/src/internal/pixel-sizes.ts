/** How large half a pixel of an image is in degrees, which differs from place to place. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { pixelsOf } from "./canvas.js";
import { projectionOf } from "./projection.js";
import type { DrawingView } from "./view.js";

/**
 * Gives half a pixel in degrees of longitude and latitude where a box of degrees is, or less: something
 * that is smaller is not larger than half a pixel in any direction.
 */
export type HalfPixel = (box: BoundingBox) => readonly [across: number, along: number];

/** How far from a place to look to see how large a pixel is there, in degrees. */
const NEAR = 0.01;
/** On how many meridians to look, where they differ. */
const MERIDIANS = 16;

/** For maps on which all places of a parallel are the same. */
function straight(view: DrawingView): HalfPixel {
  const [west, south, east, north] = view.bbox;
  const { project } = projectionOf(view);
  const y = (latitude: number): number => project(0, latitude)[1];
  const across = (east - west) / view.width / 2 / (project(1, 0)[0] - project(0, 0)[0]);
  const half = (north - south) / view.height / 2;
  /** By the whole degrees away from the equator. */
  const along = Array.from({ length: 91 }, (_, degrees) =>
    // The pole itself can be infinitely far away.
    degrees > 89 ? 0 : half / ((y(degrees + NEAR) - y(degrees - NEAR)) / (2 * NEAR)),
  );
  const at = (latitude: number): number => along[Math.min(90, Math.ceil(Math.abs(latitude)))] ?? 0;
  return ([, bottom, , top]) => [
    across,
    // Degrees get larger towards the poles on some maps, and smaller on others.
    Math.min(at(bottom), at(top), bottom < 0 && top > 0 ? at(0) : Infinity),
  ];
}

/** For all others, in the part of the map that is in a box of degrees. */
function bent(view: DrawingView, [west, south, east, north]: BoundingBox): HalfPixel {
  const toPixel = pixelsOf(view);
  const distance = (from: readonly [number, number], to: readonly [number, number]): number => {
    const [[x, y], [otherX, otherY]] = [toPixel(...from), toPixel(...to)];
    const far = Math.hypot(otherX - x, otherY - y) / (2 * NEAR);
    // Beyond the edge of the map, there is nothing to be seen.
    return Number.isFinite(far) ? far : 0;
  };
  const [lowest, highest] = [Math.floor(south), Math.ceil(north)];
  const rows = new Map<number, readonly [across: number, along: number]>();
  const rowAt = (degrees: number): readonly [across: number, along: number] => {
    const known = rows.get(degrees);
    if (known !== undefined) {
      return known;
    }
    const latitude = Math.max(-90 + NEAR, Math.min(90 - NEAR, degrees));
    let [across, along] = [0, 0];
    for (let index = 0; index < MERIDIANS; index += 1) {
      const longitude = west + ((east - west) * (index + 0.5)) / MERIDIANS;
      const [x1, x2] = [longitude - NEAR, longitude + NEAR];
      const [y1, y2] = [latitude - NEAR, latitude + NEAR];
      across = Math.max(across, distance([x1, latitude], [x2, latitude]));
      along = Math.max(along, distance([longitude, y1], [longitude, y2]));
    }
    const row = [0.5 / across, 0.5 / along] as const;
    rows.set(degrees, row);
    return row;
  };
  const inside = (degrees: number): number => Math.max(lowest, Math.min(highest, degrees));
  return ([, bottom, , top]) => {
    let [across, along] = [Infinity, Infinity];
    for (let row = inside(Math.floor(bottom)); row <= inside(Math.ceil(top)); row += 1) {
      const [x, y] = rowAt(row);
      [across, along] = [Math.min(across, x), Math.min(along, y)];
    }
    // Where the map shows nothing, nothing is too small.
    return [Number.isFinite(across) ? across : 0, Number.isFinite(along) ? along : 0];
  };
}

/**
 * Makes the function that says how large half a pixel is.
 *
 * @param view - The image.
 * @param box - What it shows, in degrees.
 */
export function halfPixel(view: DrawingView, box: BoundingBox): HalfPixel {
  return projectionOf(view).isCylindrical ? straight(view) : bent(view, box);
}
