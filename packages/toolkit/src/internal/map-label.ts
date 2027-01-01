/** Collects what the texts of a map need to find their places. */
import type { LabelSpot } from "@map-worker/core/plugin";

import type { AreaReport, Size } from "../drawing-types.js";
import type { LabeledSymbol, MapLabel } from "../label-types.js";
import { labelSize } from "./label.js";

/** Between a symbol and its text, in pixels. */
const GAP = 2;

/** To the right of a symbol, to the left, above and below. */
function beside({ at, box }: LabeledSymbol, { width, height }: Size): readonly LabelSpot[] {
  const [left, top, right, bottom] = box;
  const [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2];
  return [
    { at, x: right + GAP + width / 2, y: middleY },
    { at, x: left - GAP - width / 2, y: middleY },
    { at, x: middleX, y: top - GAP - height / 2 },
    { at, x: middleX, y: bottom + GAP + height / 2 },
  ];
}

/** The text of an area, which goes into it, or of a line, which goes on it. */
export function areaLabel({
  id,
  style,
  label,
}: Pick<AreaReport, "id" | "style" | "label">): MapLabel {
  const { text, color } = style;
  const { places, box, isLine } = label;
  return {
    id,
    text,
    color,
    size: labelSize(text),
    spots: places.map((at) => ({ at, x: 0, y: 0 })),
    room: { box, isLine },
  };
}

/**
 * The text of a symbol, which goes beside it.
 *
 * @param report - What the text is, and where the symbol is. It can be empty: the symbol still needs its
 * room then.
 */
export function symbolLabel({
  at,
  box,
  ...label
}: Pick<MapLabel, "id" | "text" | "color" | "order"> & LabeledSymbol): MapLabel {
  const size = labelSize(label.text);
  return { ...label, size, spots: beside({ at, box }, size), symbol: { at, box } };
}
