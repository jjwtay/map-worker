/** Draws a layer: areas and lines, their edges, symbols over them, and the texts of all. */
import {
  areaPainter,
  drawLabel,
  type DrawingView,
  labelSize,
  type Painter,
  type Pixel,
  pixelsOf,
  projectionOf,
  Scales,
  symbolPainter,
} from "@map-worker/toolkit/drawing";
import type { DrawnReport } from "@map-worker/toolkit/live";

import { drawEdges } from "./edges.js";
import { MARK_ROOM, markShapes, markSymbols, ringOf } from "./marks.js";
import type { AixmReport, PointReport, ShapeReport } from "./reports.js";
import { denominatorOf } from "./scales.js";
import { placeTexts, type TextOwner } from "./texts.js";

type Drawn<R extends AixmReport> = DrawnReport<R>;

const isPoint = (report: AixmReport): report is PointReport => report.draws === "symbol";
const isShape = (report: AixmReport): report is ShapeReport => report.draws === "shape";

/** The place of a symbol, and where its image is around it. */
function ownerOf(report: PointReport | ShapeReport): TextOwner {
  const { id } = report;
  if (isShape(report)) {
    // After all symbols.
    return { id, text: report.chart.text, order: 1, label: report.label };
  }
  const { size, anchor = [size.width / 2, size.height / 2], rank, text } = report;
  const [longitude = 0, latitude = 0] = report.geometry.coordinates;
  const [x, y] = anchor;
  const ring = ringOf(report);
  const box = report.isMarked
    ? ([
        ring.x - ring.radius,
        ring.y - ring.radius,
        ring.x + ring.radius,
        ring.y + ring.radius,
      ] as const)
    : ([-x, -y, size.width - x, size.height - y] as const);
  return {
    id,
    text,
    order: -rank,
    at: [longitude, latitude],
    box,
  };
}

/**
 * Makes the painter of a layer.
 *
 * @param largestOf - The largest scale denominator at which a type is drawn.
 */
export function aixmPainter(largestOf: (type: string) => number): Painter<AixmReport> {
  const [areas, symbols] = [areaPainter(), symbolPainter()];
  let shown: readonly (PointReport | ShapeReport)[] = [];
  let reach = 0;
  const isDrawnAt = (denominator: number) => {
    const known = new Map<string, boolean>();
    return ({ type }: AixmReport): boolean => {
      const isDrawn = known.get(type) ?? denominator <= largestOf(type);
      known.set(type, isDrawn);
      return isDrawn;
    };
  };
  const texts = new Scales((scale) => {
    const meters = scale.resolution * projectionOf(scale).meters;
    return {
      isDrawn: isDrawnAt(denominatorOf(meters)),
      places: placeTexts(
        shown.filter(isDrawnAt(denominatorOf(meters))).map(ownerOf),
        scale,
        labelSize,
      ),
    };
  });

  /** What is drawn at a scale, by how it is drawn. */
  const partsOf = (reports: readonly Drawn<AixmReport>[], view: DrawingView) => {
    const { isDrawn, places } = texts.of(view);
    const shapes: Drawn<ShapeReport>[] = [];
    const points: Drawn<PointReport>[] = [];
    for (const { wkb, report } of reports) {
      if (isShape(report) && isDrawn(report)) {
        shapes.push({ wkb, report });
      } else if (isPoint(report) && isDrawn(report)) {
        points.push({ wkb, report });
      }
    }
    return { shapes, points, places };
  };

  return {
    show: (reports) => {
      const all = [...reports];
      const [shapes, points] = [all.filter(isShape), all.filter(isPoint)];
      shown = [...shapes, ...points];
      areas.show(shapes);
      symbols.show(points);
      texts.clear();
      reach = Math.max(areas.reach(), symbols.reach()) + MARK_ROOM;
      for (const report of shown) {
        const { width, height } = labelSize(isShape(report) ? report.chart.text : report.text);
        // Beside a symbol, a text begins where the symbol ends.
        const from = isPoint(report)
          ? Math.max(report.size.width, report.size.height) + MARK_ROOM
          : 0;
        reach = Math.max(reach, from + width, from + height);
      }
    },
    reach: () => reach,
    draw: async (reports, view, signal) => {
      const { shapes, points, places } = partsOf(reports, view);
      const canvas = await areas.draw(shapes, view, signal);
      const context = canvas.getContext("2d");
      if (context === null) {
        throw new Error("the browser gives no canvas to draw on");
      }
      drawEdges(
        context,
        shapes.map(({ report }) => report),
        view,
      );
      markShapes(
        context,
        shapes.map(({ report }) => report),
        view,
      );
      if (points.length > 0) {
        context.drawImage(await symbols.draw(points, view, signal), 0, 0);
      }
      markSymbols(
        context,
        points.map(({ report }) => report),
        view,
      );
      const toPixel = pixelsOf(view);
      const { pixelRatio } = view;
      for (const { report } of [...shapes, ...points]) {
        const place = places.get(report.id);
        if (place !== undefined) {
          const { at, x, y } = place;
          const label = isShape(report) ? report.chart : report;
          const [left, top] = toPixel(...at);
          const pixel = [left + x * pixelRatio, top + y * pixelRatio] as const;
          drawLabel(context, label, pixel, pixelRatio);
        }
      }
      return canvas;
    },
    idsAt: (reports, view, pixel: Pixel) => {
      const { shapes, points } = partsOf(reports, view);
      return [...symbols.idsAt(points, view, pixel), ...areas.idsAt(shapes, view, pixel)].slice(
        0,
        pixel.count,
      );
    },
  };
}
