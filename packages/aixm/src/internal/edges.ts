/** Draws what charts have along the inside of the edge of an area, such as slanted lines. */
import { type ChartStyle, edgePath } from "@aixm-ts/symbols";
import type { FeatureGeometry } from "@map-worker/core/plugin";
import { type DrawingView, pixelsOf } from "@map-worker/features/drawing";

import type { ShapeReport } from "./reports.js";

type Context = OffscreenCanvasRenderingContext2D;
type Pixel = readonly [x: number, y: number];

/** The rings of each polygon, the outer one first. */
function polygonsOf(
  geometry: FeatureGeometry,
): readonly (readonly (readonly (readonly number[])[])[])[] {
  switch (geometry.type) {
    case "Polygon":
      return [geometry.coordinates];
    case "MultiPolygon":
      return geometry.coordinates;
    default:
      return [];
  }
}

function paint(
  context: Context,
  along: Path2D,
  { edge, color }: ChartStyle,
  pixelRatio: number,
): void {
  if (edge === "band" || edge === "stippled") {
    context.fillStyle = color;
    context.fill(along);
  } else {
    context.strokeStyle = color;
    context.lineWidth = pixelRatio;
    context.setLineDash([]);
    context.stroke(along);
  }
}

/**
 * Draws what is along the edge of an area.
 *
 * @param polygons - The rings of each polygon in pixels of the image, the outer one first.
 */
export function drawEdge(
  context: Context,
  polygons: readonly (readonly (readonly Pixel[])[])[],
  chart: ChartStyle,
  { width, height, pixelRatio }: Pick<DrawingView, "width" | "height" | "pixelRatio">,
): void {
  if (chart.edge === "line") {
    return;
  }
  const inside = new Path2D();
  const along = new Path2D();
  for (const rings of polygons) {
    for (const [index, pixels] of rings.entries()) {
      for (const [at, [x, y]] of pixels.entries()) {
        if (at === 0) {
          inside.moveTo(x, y);
        } else {
          inside.lineTo(x, y);
        }
      }
      const options = {
        width: chart.edgeWidth * pixelRatio,
        spacing: (chart.edge === "ticks" ? 24 : 6) * pixelRatio,
        isHole: index > 0,
        within: [0, 0, width, height] as const,
      };
      along.addPath(new Path2D(edgePath(pixels, chart.edge, options)));
    }
  }
  context.save();
  // In a sharp corner, they would reach out of the area.
  context.clip(inside, "evenodd");
  context.globalAlpha = chart.edgeOpacity;
  paint(context, along, chart, pixelRatio);
  context.restore();
}

/** Draws the edges of areas, over them. */
export function drawEdges(
  context: Context,
  reports: readonly ShapeReport[],
  view: DrawingView,
): void {
  const { toX, toY } = pixelsOf(view);
  for (const { geometry, chart } of reports) {
    if (chart.edge !== "line") {
      const polygons = polygonsOf(geometry).map((rings) =>
        rings.map((ring) => ring.map(([x = 0, y = 0]): Pixel => [toX(x), toY(y)])),
      );
      drawEdge(context, polygons, chart, view);
    }
  }
}
