/** What the symbols and lines of a layer mean, drawn as on the map. */
import {
  type ChartFeature,
  type ChartRole,
  type ChartStyle,
  chartStyle,
  type ChartSymbol,
  chartSymbol,
} from "@aixm-ts/symbols";
import type { LegendEntry, LegendRequest } from "@map-worker/core/plugin";
import { areaSymbol, contextOf, drawSymbol, paintArea } from "@map-worker/toolkit/drawing";

import type { AixmLayer } from "../types.js";
import { drawEdge } from "./edges.js";
import { changeSymbol } from "./marks.js";
import { largestFor } from "./scales.js";

interface Point {
  readonly type: string;
  /** What the charts call it, unless this says something else. */
  readonly title?: string;
  readonly feature?: Omit<ChartFeature, "@type">;
  readonly role?: ChartRole;
}

/** An area, or a line. */
type Shape = Omit<Point, "role">;

const airspace = (type: string, title?: string): Shape => ({
  type: "Airspace",
  feature: { type },
  ...(title !== undefined && { title }),
});
const inClass = (classification: string, title: string): Shape => ({
  type: "Airspace",
  title,
  feature: { type: "TMA", class: [{ classification }] },
});

/** Those that look the same are one entry. */
const SHAPES: readonly Shape[] = [
  airspace("FIR"),
  airspace("TMA", "Controlled airspace, such as a terminal control area"),
  inClass("A", "The same, class A"),
  inClass("C", "The same, class B, C or D"),
  inClass("E", "The same, class E"),
  inClass("F", "The same, class F"),
  inClass("G", "The same, class G"),
  airspace("CTR"),
  airspace("ATZ"),
  airspace("ADV"),
  airspace("D", "Prohibited, restricted, danger or reserved area"),
  airspace("ADIZ"),
  airspace("SECTOR", "Another airspace"),
  { type: "RouteSegment" },
  { type: "RunwayElement" },
  { type: "TaxiwayElement", title: "Taxiway, apron" },
  { type: "ApronElement", title: "Taxiway, apron" },
];

const navaid = (type: string, title?: string): Point => ({
  type: "Navaid",
  feature: { type },
  ...(title !== undefined && { title }),
});

const POINTS: readonly Point[] = [
  { type: "AirportHeliport", feature: { controlType: "CIVIL" } },
  { type: "AirportHeliport", feature: { controlType: "MIL" } },
  { type: "AirportHeliport", feature: { controlType: "JOINT" } },
  { type: "AirportHeliport" },
  { type: "AirportHeliport", feature: { type: "HP" } },
  { type: "AirportHeliport", feature: { type: "LS" } },
  { type: "AirportHeliport", feature: { abandoned: "YES" } },
  navaid("VOR"),
  navaid("DME"),
  navaid("VOR_DME"),
  navaid("NDB"),
  navaid("NDB_DME"),
  navaid("TACAN"),
  navaid("VORTAC"),
  navaid("MKR"),
  navaid("OTHER", "Another radio navigation aid"),
  { type: "DesignatedPoint", title: "Reporting point, on request" },
  {
    type: "DesignatedPoint",
    title: "Reporting point, compulsory",
    role: { reporting: "COMPULSORY" },
  },
  { type: "DesignatedPoint", role: { isWaypoint: true } },
  {
    type: "HoldingPattern",
    title: "Holding pattern",
    feature: { inboundCourse: 90, turnDirection: "RIGHT" },
  },
  { type: "Localizer", title: "Localizer", feature: { trueBearing: 90 } },
  { type: "VerticalStructure" },
  { type: "VerticalStructure", feature: { lighted: "YES" } },
  { type: "VerticalStructure", feature: { group: "YES" } },
  { type: "VerticalStructure", feature: { type: "WINDMILL" } },
  { type: "AeronauticalGroundLight" },
  { type: "TouchDownLiftOff" },
  { type: "AirportHotSpot" },
  { type: "RunwayVisualRange" },
  { type: "CheckpointVOR" },
  { type: "ApproachLightingSystem", title: "Light of a runway or a taxiway" },
];

/** The middle of the symbol in the middle of the image, as large as it fits. */
function symbolImage(symbol: ChartSymbol, { width, height }: LegendRequest): OffscreenCanvas {
  const context = contextOf(width, height);
  const scale = Math.min(width / symbol.width, height / symbol.height);
  context.translate(width / 2, height / 2);
  context.scale(scale, scale);
  context.translate(-symbol.width / 2, -symbol.height / 2);
  drawSymbol(context, symbol);
  return context.canvas;
}

/** A box with what is along its edge, or a line for a route. */
function shapeImage(style: ChartStyle, isLine: boolean, request: LegendRequest): OffscreenCanvas {
  const drawn = { ...style, text: "" };
  if (isLine) {
    return areaSymbol(drawn, request);
  }
  const { width, height, pixelRatio } = request;
  const context = contextOf(width, height);
  const inset = (style.width / 2 + 1) * pixelRatio;
  const [right, bottom] = [width - inset, height - inset];
  const ring = [
    [inset, inset],
    [right, inset],
    [right, bottom],
    [inset, bottom],
    [inset, inset],
  ] as const;
  const inside = new Path2D();
  inside.rect(inset, inset, width - 2 * inset, height - 2 * inset);
  paintArea(context, drawn, { inside, edge: inside, isArea: true }, pixelRatio);
  drawEdge(
    context,
    [{ inside: [ring], borders: [{ pixels: ring, isHole: false }] }],
    style,
    request,
  );
  return context.canvas;
}

/** Makes the legend of a layer, which is the same whatever is loaded. */
export function aixmLegend(
  { types, colors, maxScaleDenominators, marksChanges = true }: AixmLayer,
  request: LegendRequest,
): readonly LegendEntry[] {
  const { scaleDenominator = 0 } = request;
  const isDrawn = ({ type }: Shape): boolean =>
    (types === undefined || types.includes(type)) &&
    scaleDenominator <= largestFor(type, maxScaleDenominators);
  const own = colors === undefined ? {} : { colors };
  const entries = new Map<string, LegendEntry>();
  const add = (title: string, makeImage: () => OffscreenCanvas): void => {
    if (!entries.has(title)) {
      entries.set(title, { title, image: makeImage() });
    }
  };
  for (const shape of SHAPES.filter(isDrawn)) {
    const style = chartStyle({ ...shape.feature, "@type": shape.type }, own);
    if (style !== undefined) {
      const isLine = shape.type === "RouteSegment";
      add(shape.title ?? style.label, () => shapeImage(style, isLine, request));
    }
  }
  for (const point of POINTS.filter(isDrawn)) {
    const { type, title, feature, role } = point;
    const symbol = chartSymbol({ ...feature, "@type": type }, { ...own, ...(role && { role }) });
    if (symbol !== undefined) {
      add(title ?? symbol.label, () => symbolImage(symbol, request));
    }
  }
  if (marksChanges && entries.size > 0) {
    add("Orange ring or band: changed for a time, as by a NOTAM", () => changeSymbol(request));
  }
  return [...entries.values()];
}
