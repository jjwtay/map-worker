/** Knows where the texts of a layer have room at a scale, before any of them has a place. */
import type { BoundingBox, LabelSpot } from "@map-worker/core/plugin";

import type { Scale } from "../drawing-types.js";
import type { MapLabel } from "../label-types.js";
import type { Position } from "../projection-types.js";
import { projectionOf } from "./projection.js";
import { boxAround, TakenRoom } from "./taken-room.js";

/** Most texts are not longer. */
export const CELL = { width: 64, height: 64 };

const areaOf = ([left, top, right, bottom]: BoundingBox): number => (right - left) * (bottom - top);

/** A text at a scale. */
export interface ScaledLabel {
  readonly label: MapLabel;
  /** Its area or line, in pixels of the page from the origin of the map. */
  readonly room: BoundingBox | undefined;
  /** The lower goes first. */
  readonly order: number;
}

/** Whether an area has room for its text, which a line does not need across it. */
function fits({ label: { size, room: owner }, room }: ScaledLabel, text: BoundingBox): boolean {
  if (room === undefined) {
    return true;
  }
  const [left, top, right, bottom] = room;
  return owner?.isLine === true
    ? size.width <= Math.max(right - left, bottom - top)
    : text[0] >= left && text[2] <= right && text[1] >= top && text[3] <= bottom;
}

export class LabelRooms {
  readonly #toPixels: (place: Position) => Position;
  readonly #boxOf: (box: BoundingBox) => BoundingBox;
  readonly #symbols = new TakenRoom(CELL);

  /** @param labels - Those of all reports of the layer, since no text covers a symbol. */
  constructor(labels: readonly MapLabel[], scale: Scale) {
    const { project, projectBox } = projectionOf(scale);
    const { resolution } = scale;
    this.#toPixels = (place) => {
      const [x, y] = project(...place);
      return [x / resolution, -y / resolution];
    };
    this.#boxOf = (box) => {
      const [west, south, east, north] = projectBox(box);
      return [west / resolution, -north / resolution, east / resolution, -south / resolution];
    };
    for (const { symbol } of labels) {
      if (symbol !== undefined) {
        const [x, y] = this.#toPixels(symbol.at);
        const [left, top, right, bottom] = symbol.box;
        this.#symbols.add([x + left, y + top, x + right, y + bottom]);
      }
    }
  }

  /** What only has to be worked out once for all places of a text. */
  scaled(label: MapLabel): ScaledLabel {
    const room = label.room && this.#boxOf(label.room.box);
    return { label, room, order: label.order ?? (room === undefined ? 0 : areaOf(room)) };
  }

  /** The box that a text needs at a place, in pixels of the page, or nothing when it cannot go there. */
  at(one: ScaledLabel, spot: LabelSpot): BoundingBox | undefined {
    const [x, y] = this.#toPixels(spot.at);
    const box = boxAround(x + spot.x, y + spot.y, one.label.size);
    return fits(one, box) && this.#symbols.isFree(box) ? box : undefined;
  }
}
