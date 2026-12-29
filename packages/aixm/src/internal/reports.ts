/** How an item looks in a layer. */
import {
  type ChartColors,
  type ChartFeature,
  type ChartRole,
  type ChartStyle,
  chartStyle,
  type ChartSymbol,
  chartSymbol,
} from "@aixm-ts/symbols";
import { type AreaReport, labelPlace, type SymbolReport } from "@map-worker/features/drawing";
import type { Report } from "@map-worker/features/live";

import type { Item } from "./items.js";

interface Typed {
  readonly type: string;
}

/** A symbol at a place, with a text beside it. */
export interface PointReport extends SymbolReport, Typed {
  readonly draws: "symbol";
  readonly text: string;
  readonly color: string;
}

/** An area or a line. Its text is not in `style`, since it is placed with those of the symbols. */
export interface ShapeReport extends AreaReport, Typed {
  readonly draws: "shape";
  readonly chart: ChartStyle;
}

/** Something that charts do not have, or that has no place. */
export interface HiddenReport extends Report, Typed {
  readonly draws: "nothing";
}

export type AixmReport = PointReport | ShapeReport | HiddenReport;

/** The symbols of charts are larger than those of most maps. */
const SIZE = 24;
/** The higher one is over the lower one, and its text goes first. */
const RANKS: ReadonlyMap<string, number> = new Map(
  [
    "VerticalStructure",
    "HoldingPattern",
    "Localizer",
    "DesignatedPoint",
    "NDB",
    "DME",
    "TACAN",
    "VOR",
    "Navaid",
    "AirportHeliport",
  ].map((type, index) => [type, index + 1]),
);

/** The color of the symbol itself, without the light edge around it. */
const colorOf = ({ marks }: ChartSymbol): string => {
  const last = marks.at(-1);
  return last?.stroke ?? last?.fill ?? "#000000";
};

/** Makes the report of an item for a layer with some colors. */
export function reportOf(
  { id, type, geometry, fields, place }: Item,
  role: ChartRole | undefined,
  colors: Partial<ChartColors> | undefined,
): AixmReport {
  const report = { id, geometry, properties: fields, type };
  // The symbol of a navaid shows its equipment, which is at the same place.
  if (geometry === null || role?.isEquipment === true) {
    return { ...report, draws: "nothing" };
  }
  const feature: ChartFeature = {
    ...(JSON.parse(String(fields.properties)) as object),
    "@type": type,
    ...(place !== undefined && { "@geometry": place }),
  };
  const own = colors === undefined ? {} : { colors };
  if (geometry.type === "Point") {
    const symbol = chartSymbol(feature, { size: SIZE, ...own, ...(role && { role }) });
    return symbol === undefined
      ? { ...report, draws: "nothing" }
      : {
          ...report,
          geometry,
          draws: "symbol",
          size: { width: symbol.width, height: symbol.height },
          anchor: symbol.anchor,
          symbol: () => symbol,
          imageKey: symbol.key,
          rank: RANKS.get(type) ?? 0,
          time: 0,
          text: symbol.text,
          color: colorOf(symbol),
        };
  }
  const chart = chartStyle(feature, own);
  return chart === undefined || geometry.type === "MultiPoint"
    ? { ...report, draws: "nothing" }
    : {
        ...report,
        geometry,
        draws: "shape",
        style: { ...chart, text: "" },
        chart,
        label: labelPlace(geometry),
      };
}
