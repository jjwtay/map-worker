/** Chooses which texts are drawn, and where, so that none covers another. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { AreaReport, Scale, Size } from "../drawing-types.js";
import type { Position } from "../projection-types.js";
import { projectionOf } from "./projection.js";

/** Where texts go, in degrees, by the ids of their reports. One without room is not there. */
export type Labels = ReadonlyMap<string, Position>;

/** A text, in pixels of the page from the origin of the map. */
interface Placed extends Size {
  readonly x: number;
  readonly y: number;
}

const scaled = ([west, south, east, north]: BoundingBox, resolution: number): BoundingBox => [
  west / resolution,
  south / resolution,
  east / resolution,
  north / resolution,
];

const covers = (a: Placed, b: Placed): boolean =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2;

/**
 * Places the texts of **all** reports of a layer at a scale, and not only of those in an image, so
 * that the images beside each other fit. The smallest areas go first, since they have the fewest
 * places.
 */
export function placeLabels(
  reports: Iterable<AreaReport>,
  scale: Scale,
  sizeOf: (text: string) => Size,
): Labels {
  const { project, projectBox } = projectionOf(scale);
  const { resolution } = scale;
  const waiting = [...reports]
    .map((report) => {
      const { box, isLine } = report.label;
      const [west, south, east, north] = scaled(projectBox(box), resolution);
      return { report, isLine, west, south, east, north, area: (east - west) * (north - south) };
    })
    .toSorted((a, b) => a.area - b.area || (a.report.id < b.report.id ? -1 : 1));

  const labels = new Map<string, Position>();
  const placed: Placed[] = [];
  for (const { report, isLine, west, south, east, north } of waiting) {
    const { width, height } = sizeOf(report.style.text);
    const isInside = ({ x, y }: Placed): boolean =>
      x - width / 2 >= west &&
      x + width / 2 <= east &&
      y - height / 2 >= south &&
      y + height / 2 <= north;
    if (width === 0 || (isLine && width > Math.max(east - west, north - south))) {
      continue;
    }
    for (const place of report.label.places) {
      const [mapX, mapY] = project(...place);
      const [x, y] = [mapX / resolution, mapY / resolution];
      const label = { x, y, width, height };
      if ((isLine || isInside(label)) && !placed.some((other) => covers(label, other))) {
        placed.push(label);
        labels.set(report.id, place);
        break;
      }
    }
  }
  return labels;
}
