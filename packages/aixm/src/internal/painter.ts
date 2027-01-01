/** Draws a layer: areas and lines, their edges, symbols over them, and the texts of all. */
import {
  areaLabel,
  areaPainter,
  drawLabels,
  type DrawingView,
  type LabelLayout,
  labelsIn,
  type MapLabel,
  type Painter,
  type Pixel,
  placeLabels,
  projectionOf,
  Scales,
  symbolLabel,
  symbolPainter,
} from "@map-worker/toolkit/drawing";
import type { DrawnReport } from "@map-worker/toolkit/live";

import { drawEdges } from "./edges.js";
import { MARK_ROOM, markShapes, markSymbols, ringOf } from "./marks.js";
import type { AixmReport, PointReport, ShapeReport } from "./reports.js";
import { denominatorOf } from "./scales.js";

type Drawn<R extends AixmReport> = DrawnReport<R>;

const isPoint = (report: AixmReport): report is PointReport => report.draws === "symbol";
const isShape = (report: AixmReport): report is ShapeReport => report.draws === "shape";

/** The text of a report. Those of areas and lines go after those of all symbols. */
function labelOf(report: PointReport | ShapeReport): MapLabel {
  const { id } = report;
  if (isShape(report)) {
    return { ...areaLabel({ id, style: report.chart, label: report.label }), order: 1 };
  }
  const { size, anchor = [size.width / 2, size.height / 2], rank, text, color } = report;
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
  return symbolLabel({ id, text, color, order: -rank, at: [longitude, latitude], box });
}

/**
 * Makes the painter of a layer.
 *
 * @param largestOf - The largest scale denominator at which a type is drawn.
 */
export function aixmPainter(largestOf: (type: string) => number): Painter<AixmReport> {
  const [areas, symbols] = [areaPainter(), symbolPainter()];
  let labels: readonly { readonly report: AixmReport; readonly label: MapLabel }[] = [];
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
    const isDrawn = isDrawnAt(denominatorOf(scale.resolution * projectionOf(scale).meters));
    const drawn = labels.flatMap(({ report, label }) => (isDrawn(report) ? [label] : []));
    const layout: LabelLayout = { labels: drawn, scale, spots: placeLabels(drawn, scale) };
    return { isDrawn, layout };
  });

  /** What is drawn at a scale, by how it is drawn. */
  const partsOf = (reports: readonly Drawn<AixmReport>[], view: DrawingView) => {
    const { isDrawn, layout } = texts.of(view);
    const shapes: Drawn<ShapeReport>[] = [];
    const points: Drawn<PointReport>[] = [];
    for (const { wkb, report } of reports) {
      if (isShape(report) && isDrawn(report)) {
        shapes.push({ wkb, report });
      } else if (isPoint(report) && isDrawn(report)) {
        points.push({ wkb, report });
      }
    }
    return { shapes, points, spots: layout.spots };
  };

  return {
    show: (reports) => {
      const all = [...reports];
      const [shapes, points] = [all.filter(isShape), all.filter(isPoint)];
      labels = [...shapes, ...points].map((report) => ({ report, label: labelOf(report) }));
      areas.show(shapes);
      symbols.show(points);
      texts.clear();
      reach = Math.max(areas.reach(), symbols.reach()) + MARK_ROOM;
      for (const { report, label } of labels) {
        const { width, height } = label.size;
        // Beside a symbol, a text begins where the symbol ends.
        const from = isPoint(report)
          ? Math.max(report.size.width, report.size.height) + MARK_ROOM
          : 0;
        reach = Math.max(reach, from + width, from + height);
      }
    },
    reach: () => reach,
    draw: async (reports, view, signal) => {
      const { shapes, points, spots } = partsOf(reports, view);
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
      const drawn = [
        ...shapes.map(({ report: { id, chart } }) => ({ ...chart, id })),
        ...points.map(({ report }) => report),
      ];
      drawLabels(context, drawn, spots, view);
      return canvas;
    },
    idsAt: (reports, view, pixel: Pixel) => {
      const { shapes, points } = partsOf(reports, view);
      return [...symbols.idsAt(points, view, pixel), ...areas.idsAt(shapes, view, pixel)].slice(
        0,
        pixel.count,
      );
    },
    labels: (view) => labelsIn(texts.of(view).layout, view),
  };
}
