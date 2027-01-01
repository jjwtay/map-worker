/** Chooses which texts are drawn, and where, so that none covers another text or a symbol. */
import type { LabelSpot } from "@map-worker/core/plugin";

import type { Scale } from "../drawing-types.js";
import type { LabelSpots, MapLabel } from "../label-types.js";
import { CELL, LabelRooms, type ScaledLabel } from "./label-room.js";
import { TakenRoom } from "./taken-room.js";

const inOrder = (a: ScaledLabel, b: ScaledLabel): number =>
  a.order - b.order || (a.label.id < b.label.id ? -1 : a.label.id > b.label.id ? 1 : 0);

/**
 * Places the texts of **all** reports of a layer at a scale, and not only of those in an image, so that
 * the images beside each other fit.
 *
 * @param labels - The texts, from `areaLabel` and `symbolLabel`.
 * @param scale - The scale of the map.
 * @returns The places by the ids. One without room is not there.
 */
export function placeLabels(labels: readonly MapLabel[], scale: Scale): LabelSpots {
  const rooms = new LabelRooms(labels, scale);
  const texts = new TakenRoom(CELL);
  const waiting = labels.filter(({ text }) => text !== "").map((label) => rooms.scaled(label));
  const spots = new Map<string, LabelSpot>();
  for (const one of waiting.toSorted(inOrder)) {
    for (const spot of one.label.spots) {
      const box = rooms.at(one, spot);
      if (box !== undefined && texts.isFree(box)) {
        texts.add(box);
        spots.set(one.label.id, spot);
        break;
      }
    }
  }
  return spots;
}
