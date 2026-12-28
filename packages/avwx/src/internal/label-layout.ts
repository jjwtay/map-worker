/** Chooses which texts are drawn, and where, so that none covers another. */
import { type DrawingView, projectionOf } from "@map-worker/features/drawing";

import type { Position } from "./label-place.js";
import type { AreaReport } from "./report.js";

interface Size {
  readonly width: number;
  readonly height: number;
}

interface Scale extends Pick<DrawingView, "crs"> {
  /** How many units of the map a pixel of the page has. */
  readonly resolution: number;
}

/** Where texts go, in degrees, by the ids of their reports. One without room is not there. */
export type Labels = ReadonlyMap<string, Position>;

/** A text, in pixels of the page from the origin of the map. */
interface Placed extends Size {
  readonly x: number;
  readonly y: number;
}

const covers = (a: Placed, b: Placed): boolean =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 && Math.abs(a.y - b.y) < (a.height + b.height) / 2;

/**
 * Places the texts of **all** reports of a layer at a scale, and not only of those in an image, so
 * that the images beside each other fit. The smallest areas go first, since they have the fewest
 * places.
 */
export function placeLabels(
  reports: Iterable<AreaReport>,
  { crs, resolution }: Scale,
  sizeOf: (text: string) => Size,
): Labels {
  const projection = projectionOf(crs);
  const toPixels = ([longitude, latitude]: Position): Position => [
    projection.x(longitude) / resolution,
    projection.y(latitude) / resolution,
  ];
  const waiting = [...reports]
    .map((report) => {
      const { box, isLine } = report.label;
      const [west, south] = toPixels([box[0], box[1]]);
      const [east, north] = toPixels([box[2], box[3]]);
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
      const [x, y] = toPixels(place);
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
