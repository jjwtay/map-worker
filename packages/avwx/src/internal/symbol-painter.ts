import type { MapSymbol } from "@avwx-ts/symbols";
import { yieldToMessages } from "@map-worker/core/plugin";
import type { DrawingView } from "@map-worker/features/drawing";

import { contextOf, pixelsOf } from "./canvas.js";
import type { Painter } from "./painter.js";
import type { DrawnReport } from "./report-layer.js";
import type { SymbolReport } from "./report.js";
import { imageOf } from "./symbol-image.js";

/** How many symbols to draw before looking whether anybody still waits for them. */
const CHUNK = 500;
/** How many images of symbols are kept. All PIREPs of a day have about 20. */
const MOST_IMAGES = 200;

type Drawn = DrawnReport<SymbolReport>;

/** The lowest first. The order does not depend on the image, so that images fit to each other. */
const inOrder = (reports: readonly Drawn[]): readonly Drawn[] =>
  reports.toSorted(
    ({ report: a }, { report: b }) =>
      a.rank - b.rank || a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

/** Finds the top left corners of symbols, on whole pixels, so that their lines are sharp. */
function cornersOf(view: DrawingView): (report: SymbolReport) => readonly [number, number] {
  const { toX, toY } = pixelsOf(view);
  return ({ geometry: { coordinates }, symbol: { anchor } }) => {
    const [longitude = 0, latitude = 0] = coordinates;
    return [
      Math.round(toX(longitude) - anchor[0] * view.pixelRatio),
      Math.round(toY(latitude) - anchor[1] * view.pixelRatio),
    ];
  };
}

/** Makes the painter of a layer of symbols. */
export function symbolPainter(): Painter<SymbolReport> {
  let reach = 0;
  const images = new Map<string, OffscreenCanvas>();

  const keptImage = (symbol: MapSymbol, pixelRatio: number): OffscreenCanvas => {
    const key = `${pixelRatio} ${symbol.key}`;
    const before = images.get(key);
    if (before !== undefined) {
      return before;
    }
    if (images.size >= MOST_IMAGES) {
      images.clear();
    }
    const image = imageOf(symbol, pixelRatio);
    images.set(key, image);
    return image;
  };

  return {
    show: (reports) => {
      reach = 0;
      for (const { symbol } of reports) {
        reach = Math.max(reach, symbol.width, symbol.height);
      }
    },
    reach: () => reach,
    draw: async (reports, view, signal) => {
      const context = contextOf(view.width, view.height);
      const cornerOf = cornersOf(view);
      for (const [index, { report }] of inOrder(reports).entries()) {
        if (index > 0 && index % CHUNK === 0) {
          await yieldToMessages();
          signal.throwIfAborted();
        }
        context.drawImage(keptImage(report.symbol, view.pixelRatio), ...cornerOf(report));
      }
      return context.canvas;
    },
    idsAt: (reports, view, { i, j, count }) => {
      const cornerOf = cornersOf(view);
      return inOrder(reports)
        .toReversed()
        .filter(({ report }) => {
          const [left, top] = cornerOf(report);
          const { width, height } = report.symbol;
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
