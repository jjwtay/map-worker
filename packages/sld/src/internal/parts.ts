/** What a rule draws, as far as layers can: a filling and an edge, or a circle. */
import type { FeatureStyle } from "@map-worker/features";
import type { DrawnRule, FillStyle, GraphicStyle, StrokeStyle } from "@sld-ts/evaluate";

type Drawing = DrawnRule["drawings"][number];
/** Says what is not as in the document, to go on after the name of a rule. */
export type Report = (message: string) => void;

type Edge = Pick<FeatureStyle, "stroke" | "strokeWidth">;
type Colors = Pick<FeatureStyle, "fill"> & Edge;

/** What is drawn. A part that is not there is not drawn. */
export interface Parts {
  /** Of areas and lines. */
  readonly shape?: Colors;
  /** Of points. */
  readonly point?: Colors & Pick<FeatureStyle, "pointRadius">;
}

/** The color of what the standard leaves open. */
const GRAY = "#808080";
/** The height of a symbol without a size, in pixels. */
const SYMBOL_SIZE = 6;

function withOpacity(color: string, opacity: number, report: Report): string | undefined {
  if (opacity <= 0) {
    return undefined;
  }
  if (opacity >= 1) {
    return color;
  }
  if (!/^#[\da-f]{6}$/i.test(color)) {
    report(`its color "${color}" is drawn without its transparency`);
    return color;
  }
  return `${color}${Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")}`;
}

/** The color of a symbol that is repeated, for a plain one instead. */
function colorOf({ symbols }: GraphicStyle, report: Report): string {
  const mark = symbols.find((symbol) => symbol.kind === "mark");
  const paint = mark?.fill ?? mark?.stroke;
  return (paint && withOpacity(paint.color, paint.opacity, report)) ?? GRAY;
}

function fillOf(fill: FillStyle | undefined, report: Report): Pick<FeatureStyle, "fill"> {
  if (fill?.graphic !== undefined) {
    report("its pattern is drawn as a plain color");
    return { fill: colorOf(fill.graphic, report) };
  }
  const color = fill && withOpacity(fill.color, fill.opacity, report);
  return color === undefined ? {} : { fill: color };
}

function edgeOf(stroke: StrokeStyle | undefined, isOnGround: boolean, report: Report): Edge {
  if (stroke === undefined || stroke.width <= 0) {
    return {};
  }
  const { graphic, dashes, opacity, width } = stroke;
  if (graphic !== undefined) {
    report("the symbols along its line are drawn as a solid line");
  } else if (dashes.length > 0) {
    report("its dashes are drawn as a solid line");
  }
  const color =
    graphic === undefined ? withOpacity(stroke.color, opacity, report) : colorOf(graphic, report);
  return color === undefined ? {} : { stroke: color, strokeWidth: isOnGround ? 1 : width };
}

function pointOf(
  { symbols, size = SYMBOL_SIZE, opacity, displacement }: GraphicStyle,
  isOnGround: boolean,
  report: Report,
): Parts["point"] {
  const [symbol] = symbols;
  if (displacement.some((distance) => distance !== 0)) {
    report("its symbol is drawn without its distance from the point");
  }
  const pointRadius = (isOnGround ? SYMBOL_SIZE : size) / 2;
  if (symbol?.kind !== "mark") {
    report("its image is drawn as a circle");
    const fill = withOpacity(GRAY, opacity, report);
    return { ...(fill !== undefined && { fill }), pointRadius };
  }
  if (symbol.name.toLowerCase() !== "circle") {
    report(`its symbol "${symbol.name}" is drawn as a circle`);
  }
  const { fill, stroke } = symbol;
  return {
    ...fillOf(fill && { ...fill, opacity: fill.opacity * opacity }, report),
    ...edgeOf(stroke && { ...stroke, opacity: stroke.opacity * opacity }, isOnGround, report),
    pointRadius,
  };
}

/** What one symbolizer draws. */
export function partsOf(drawing: Drawing, report: Report): Parts {
  if (drawing.kind === "raster") {
    report("its colors are for images, and are left out");
    return {};
  }
  if (drawing.geometry !== undefined && drawing.geometry.function !== undefined) {
    report(`it draws a shape that "${drawing.geometry.function}" makes, which is left out`);
    return {};
  }
  const isOnGround = drawing.unit !== "pixel";
  if (isOnGround) {
    report("its sizes are on the ground, and are not used");
  }
  if (drawing.kind === "point") {
    const point = pointOf(drawing.graphic, isOnGround, report);
    return point === undefined ? {} : { point };
  }
  if (
    drawing.offset !== 0 ||
    (drawing.kind === "polygon" && drawing.displacement.some((distance) => distance !== 0))
  ) {
    report("it is drawn at the shape, and not beside it");
  }
  const shape = {
    ...(drawing.kind === "polygon" && fillOf(drawing.fill, report)),
    ...edgeOf(drawing.stroke, isOnGround, report),
  };
  return Object.keys(shape).length === 0 ? {} : { shape };
}

/** Whether something below it can be seen through a color. */
const isClear = (color: string): boolean => /^#[\da-f]{8}$/i.test(color);

/** Puts one on top of the other. Of two lines, two symbols or two fillings, the upper one stays. */
export function onTop(below: Parts, above: Parts, report: Report): Parts {
  if (below.shape?.stroke !== undefined && above.shape?.stroke !== undefined) {
    report("only the upper one of its lines is drawn");
  }
  if (below.shape?.fill !== undefined && isClear(above.shape?.fill ?? "")) {
    report("only the upper one of its colors is drawn");
  }
  if (below.point !== undefined && above.point !== undefined) {
    report("only the upper one of its symbols is drawn");
  }
  const shape = { ...below.shape, ...above.shape };
  const point = above.point ?? below.point;
  return {
    ...(Object.keys(shape).length > 0 && { shape }),
    ...(point !== undefined && { point }),
  };
}

export const isEmpty = ({ shape, point }: Parts): boolean =>
  shape === undefined && point === undefined;

/** The whole style, so that nothing of that of the layer is used. */
export function styleOf({ shape, point }: Parts, report: Report): FeatureStyle {
  if (shape !== undefined && point !== undefined) {
    report("its symbol is left out, since it draws areas or lines too");
  }
  return { fill: "none", stroke: "none", ...(shape ?? point) };
}
