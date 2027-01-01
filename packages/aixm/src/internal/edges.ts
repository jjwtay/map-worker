/** Draws what charts have along the inside of the edge of an area, such as slanted lines. */
import { type ChartStyle, edgePath } from "@aixm-ts/symbols";
import type { FeatureGeometry } from "@map-worker/core/plugin";
import { type DrawingView, partsAlong } from "@map-worker/toolkit/drawing";

import type { ShapeReport } from "./reports.js";

type Context = OffscreenCanvasRenderingContext2D;
type Pixel = readonly [x: number, y: number];
type Line = readonly (readonly number[])[];

/** The rings of each polygon, the outer one first. */
function polygonsOf(geometry: FeatureGeometry): readonly (readonly Line[])[] {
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

/** A ring of an area, in pixels of the image. */
export interface EdgeRing {
  /** The rings around what is inside of it: itself, unless it goes over the edge of the map. */
  readonly inside: readonly (readonly Pixel[])[];
  /** The parts of its border, each with whether it is as that of a hole, for `edgePath`. */
  readonly borders: readonly { readonly pixels: readonly Pixel[]; readonly isHole: boolean }[];
}

/** Twice the area of a ring. Whether it is negative says in which direction the ring goes. */
const areaOf = (ring: readonly (readonly number[])[]): number =>
  ring.reduce((sum, [x = 0, y = 0], index) => {
    const [nextX = 0, nextY = 0] = ring[index + 1] ?? ring[0] ?? [];
    return sum + x * nextY - nextX * y;
  }, 0);

/** Draws what is along the edge of an area. */
export function drawEdge(
  context: Context,
  rings: readonly EdgeRing[],
  chart: ChartStyle,
  { width, height, pixelRatio }: Pick<DrawingView, "width" | "height" | "pixelRatio">,
): void {
  if (chart.edge === "line") {
    return;
  }
  const clip = new Path2D();
  const along = new Path2D();
  for (const { inside, borders } of rings) {
    for (const [index, [x, y]] of inside.flatMap((ring) => [...ring.entries()])) {
      clip[index === 0 ? "moveTo" : "lineTo"](x, y);
    }
    for (const { pixels, isHole } of borders) {
      const options = {
        width: chart.edgeWidth * pixelRatio,
        spacing: (chart.edge === "ticks" ? 24 : 6) * pixelRatio,
        isHole,
        within: [0, 0, width, height] as const,
      };
      along.addPath(new Path2D(edgePath(pixels, chart.edge, options)));
    }
  }
  context.save();
  // In a sharp corner, they would reach out of the area.
  context.clip(clip, "evenodd");
  context.globalAlpha = chart.edgeOpacity;
  paint(context, along, chart, pixelRatio);
  context.restore();
}

/** Whether a line ends where it began. */
function isClosed(line: readonly Pixel[]): boolean {
  const [first, last] = [line[0], line.at(-1)];
  return first?.[0] === last?.[0] && first?.[1] === last?.[1];
}

/**
 * Makes the function that gives the rings of a polygon in an image, as far as they are on the map.
 *
 * `edgePath` finds out from a ring on which side of it the area is. For a part that is open, it closes
 * it with a straight line, which can turn the direction around. So this looks at the ring in degrees.
 */
function ringsIn(view: DrawingView): (polygon: readonly Line[]) => readonly EdgeRing[] {
  const partsOf = partsAlong(view);
  return (polygon) =>
    polygon.map((ring, index) => {
      const isHole = index > 0;
      // North is up in degrees, and down in the numbers of pixels, so the sign is the other one there.
      const isRight = areaOf(ring) > 0 === isHole;
      return {
        inside: partsOf(ring, { isRing: true }),
        borders: partsOf(ring).map((pixels) => ({
          pixels,
          isHole: isClosed(pixels) ? isHole : areaOf(pixels) < 0 === isRight,
        })),
      };
    });
}

/** Draws the edges of areas, over them. */
export function drawEdges(
  context: Context,
  reports: readonly ShapeReport[],
  view: DrawingView,
): void {
  const ringsOf = ringsIn(view);
  for (const { geometry, chart } of reports) {
    if (chart.edge !== "line") {
      drawEdge(context, polygonsOf(geometry).flatMap(ringsOf), chart, view);
    }
  }
}
