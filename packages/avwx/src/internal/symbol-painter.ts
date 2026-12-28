import { yieldToMessages } from "@map-worker/core/plugin";
import type { DrawingView } from "@map-worker/features/drawing";

import { type Context, contextOf, pixelsOf } from "./canvas.js";
import type { Painter } from "./painter.js";
import type { DrawnReport } from "./report-layer.js";
import type { SymbolReport } from "./report.js";
import { Scales } from "./scales.js";
import { drawSymbol, imageOf } from "./symbol-image.js";
import { type Size, thinned } from "./thinning.js";

/** How many symbols to draw before looking whether anybody still waits for them. */
const CHUNK = 100;
/** How many images of symbols are kept. All PIREPs of a day have about 20. */
const MOST_IMAGES = 200;

type Drawn = DrawnReport<SymbolReport>;

/** The lowest first. The order does not depend on the image, so that images fit to each other. */
const inOrder = (reports: readonly Drawn[]): readonly Drawn[] =>
  reports.toSorted(
    ({ report: a }, { report: b }) =>
      a.rank - b.rank || a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

/** Finds where a box around the place of a report begins. */
function cornersOf(
  view: DrawingView,
): (report: SymbolReport, size: Size) => readonly [left: number, top: number] {
  const { toX, toY } = pixelsOf(view);
  return ({ geometry: { coordinates } }, { width, height }) => {
    const [longitude = 0, latitude = 0] = coordinates;
    // On whole pixels, so that lines are sharp.
    return [
      Math.round(toX(longitude) - (width / 2) * view.pixelRatio),
      Math.round(toY(latitude) - (height / 2) * view.pixelRatio),
    ];
  };
}

/** Draws symbols, and keeps the images of those that many reports have. */
class SymbolImages {
  readonly #kept = new Map<string, OffscreenCanvas>();

  draw(
    context: Context,
    { symbol, imageKey }: SymbolReport,
    [left, top]: readonly [number, number],
    pixelRatio: number,
  ): void {
    if (imageKey === undefined) {
      context.save();
      context.translate(left, top);
      context.scale(pixelRatio, pixelRatio);
      drawSymbol(context, symbol());
      context.restore();
      return;
    }
    const key = `${pixelRatio} ${imageKey}`;
    let image = this.#kept.get(key);
    if (image === undefined) {
      if (this.#kept.size >= MOST_IMAGES) {
        this.#kept.clear();
      }
      image = imageOf(symbol(), pixelRatio);
      this.#kept.set(key, image);
    }
    context.drawImage(image, left, top);
  }
}

/**
 * Makes the painter of a layer of symbols.
 *
 * @param room - The room that each needs, in pixels. One that has less is not drawn. Without it, all
 * are drawn, also over each other.
 */
export function symbolPainter(room?: Size): Painter<SymbolReport> {
  let shown: readonly SymbolReport[] = [];
  let preferred: ReadonlySet<string> = new Set();
  let reach = 0;
  const images = new SymbolImages();
  const chosen = new Scales((scale) =>
    room === undefined ? undefined : thinned(shown, scale, room, preferred),
  );
  const drawnOf = (reports: readonly Drawn[], view: DrawingView): readonly Drawn[] => {
    const ids = chosen.of(view);
    return inOrder(
      ids === undefined ? reports : reports.filter(({ report }) => ids.has(report.id)),
    );
  };

  return {
    show: (reports) => {
      shown = [...reports];
      reach = 0;
      for (const { size } of shown) {
        reach = Math.max(reach, size.width / 2, size.height / 2);
      }
      // Places are rounded to whole pixels.
      reach += 1;
      chosen.clear();
    },
    prefer: (ids) => {
      preferred = ids;
      chosen.clear();
    },
    reach: () => reach,
    draw: async (reports, view, signal) => {
      const context = contextOf(view.width, view.height);
      const cornerOf = cornersOf(view);
      for (const [index, { report }] of drawnOf(reports, view).entries()) {
        if (index > 0 && index % CHUNK === 0) {
          await yieldToMessages();
          signal.throwIfAborted();
        }
        images.draw(context, report, cornerOf(report, report.size), view.pixelRatio);
      }
      return context.canvas;
    },
    idsAt: (reports, view, { i, j, count }) => {
      const cornerOf = cornersOf(view);
      return drawnOf(reports, view)
        .toReversed()
        .filter(({ report }) => {
          const { width, height } = room ?? report.size;
          const [left, top] = cornerOf(report, { width, height });
          return (
            i >= left &&
            i < left + width * view.pixelRatio &&
            j >= top &&
            j < top + height * view.pixelRatio
          );
        })
        .slice(0, count)
        .map(({ report }) => report.id);
    },
  };
}
