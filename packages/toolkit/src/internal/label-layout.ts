/** Chooses which texts are drawn, and where, so that none covers another text or a symbol. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Scale } from "../drawing-types.js";
import type { LabelSpot, MapLabel } from "../label-types.js";
import type { Position } from "../projection-types.js";
import { projectionOf } from "./projection.js";
import { boxAround, TakenRoom } from "./taken-room.js";

/** Where texts go, by their ids. One without room is not there. */
export type LabelSpots = ReadonlyMap<string, LabelSpot>;

/** Most texts are not longer. */
const CELL = { width: 64, height: 64 };

interface Waiting {
  readonly label: MapLabel;
  /** Its area or line, in pixels of the page from the origin of the map. */
  readonly room: BoundingBox | undefined;
  readonly order: number;
}

const areaOf = ([left, top, right, bottom]: BoundingBox): number => (right - left) * (bottom - top);

const inOrder = (a: Waiting, b: Waiting): number =>
  a.order - b.order || (a.label.id < b.label.id ? -1 : a.label.id > b.label.id ? 1 : 0);

/** Whether an area has room for its text, which a line does not need across it. */
function fits({ label: { size, room: owner }, room }: Waiting, text: BoundingBox): boolean {
  if (room === undefined) {
    return true;
  }
  const [left, top, right, bottom] = room;
  return owner?.isLine === true
    ? size.width <= Math.max(right - left, bottom - top)
    : text[0] >= left && text[2] <= right && text[1] >= top && text[3] <= bottom;
}

/**
 * Places the texts of **all** reports of a layer at a scale, and not only of those in an image, so that
 * the images beside each other fit.
 *
 * @param labels - The texts, from `areaLabel` and `symbolLabel`.
 * @param scale - The scale of the map.
 * @returns The places by the ids. One without room is not there.
 */
export function placeLabels(labels: readonly MapLabel[], scale: Scale): LabelSpots {
  const { project, projectBox } = projectionOf(scale);
  const { resolution } = scale;
  const toPixels = (place: Position): Position => {
    const [x, y] = project(...place);
    return [x / resolution, -y / resolution];
  };
  const roomOf = (box: BoundingBox): BoundingBox => {
    const [west, south, east, north] = projectBox(box);
    return [west / resolution, -north / resolution, east / resolution, -south / resolution];
  };

  const taken = new TakenRoom(CELL);
  for (const { symbol } of labels) {
    if (symbol !== undefined) {
      const [x, y] = toPixels(symbol.at);
      const [left, top, right, bottom] = symbol.box;
      taken.add([x + left, y + top, x + right, y + bottom]);
    }
  }
  const waiting = labels
    .filter(({ text }) => text !== "")
    .map((label): Waiting => {
      const room = label.room && roomOf(label.room.box);
      return { label, room, order: label.order ?? (room === undefined ? 0 : areaOf(room)) };
    });

  const spots = new Map<string, LabelSpot>();
  for (const one of waiting.toSorted(inOrder)) {
    const { label } = one;
    for (const spot of label.spots) {
      const [x, y] = toPixels(spot.at);
      const box = boxAround(x + spot.x, y + spot.y, label.size);
      if (fits(one, box) && taken.isFree(box)) {
        taken.add(box);
        spots.set(label.id, spot);
        break;
      }
    }
  }
  return spots;
}
