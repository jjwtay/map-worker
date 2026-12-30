/** How an item looks in a layer. */
import {
  type ChartFeature,
  type ChartRole,
  type ChartStyle,
  chartStyle,
  type ChartSymbol,
  chartSymbol,
} from "@aixm-ts/symbols";
import { type AreaReport, labelPlace, type SymbolReport } from "@map-worker/toolkit/drawing";
import type { Report } from "@map-worker/toolkit/live";

import type { AixmLayer } from "../types.js";
import type { Item } from "./items.js";
import { valueAt } from "./values.js";

interface Typed {
  readonly type: string;
  /** Whether it has the mark for what is temporary. */
  readonly isMarked: boolean;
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

/** The property that the symbol of a type is turned to. */
const COURSES: ReadonlyMap<string, string> = new Map([
  ["HoldingPattern", "inboundCourse"],
  ["Localizer", "trueBearing"],
]);

/** The feature with another course, so that its symbol is right where north is not up. */
function turned(feature: ChartFeature, name: string, north: number): ChartFeature {
  const own = valueAt(feature, name);
  // It is an object when it has a unit.
  return { ...feature, [name]: Number(valueAt(own, "value") ?? own) + north };
}

/** The color of the symbol itself, without the light edge around it. */
const colorOf = ({ marks }: ChartSymbol): string => {
  const last = marks.at(-1);
  return last?.stroke ?? last?.fill ?? "#000000";
};

/** Makes the report of an item for a layer. */
export function reportOf(
  { id, type, geometry, fields, place }: Item,
  role: ChartRole | undefined,
  changedBy: readonly string[],
  { colors, marksChanges = true }: Pick<AixmLayer, "colors" | "marksChanges">,
): AixmReport {
  const isMarked = marksChanges && (fields.isChanged === true || changedBy.length > 0);
  const properties =
    changedBy.length === 0 ? fields : { ...fields, changedBy: changedBy.join(", ") };
  const report = { id, geometry, properties, type, isMarked };
  // The symbol of a navaid shows its equipment, which is at the same place. When only the equipment is
  // out of service, nothing but its mark says that.
  const isHidden = role?.isEquipment === true;
  if (geometry === null || (isHidden && !isMarked)) {
    return { ...report, draws: "nothing" };
  }
  const feature: ChartFeature = {
    ...(JSON.parse(String(fields.properties)) as object),
    "@type": type,
    ...(place !== undefined && { "@geometry": place }),
  };
  const own = colors === undefined ? {} : { colors };
  if (geometry.type === "Point") {
    const options = { size: SIZE, ...own, ...(role && { role }) };
    const symbol = chartSymbol(feature, options);
    const course = COURSES.get(type);
    return symbol === undefined
      ? { ...report, draws: "nothing" }
      : {
          ...report,
          geometry,
          draws: "symbol",
          size: { width: symbol.width, height: symbol.height },
          anchor: symbol.anchor,
          // Without its marks, it still has the room for the ring around it.
          symbol: (north) => {
            if (isHidden) {
              return { ...symbol, marks: [] };
            }
            const isTurned = course !== undefined && north !== 0;
            return (isTurned && chartSymbol(turned(feature, course, north), options)) || symbol;
          },
          hasDirection: course !== undefined,
          imageKey: isHidden ? `no ${symbol.key}` : symbol.key,
          rank: RANKS.get(type) ?? 0,
          time: 0,
          text: isHidden ? "" : symbol.text,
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
