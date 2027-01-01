import { yieldToMessages } from "@map-worker/core/plugin";

import type { Size } from "../drawing-types.js";
import type { DrawnReport } from "../live-types.js";
import type { SymbolPainter, SymbolReport } from "../symbol-types.js";
import { contextOf, pixelsOf } from "./canvas.js";
import { northOf } from "./north.js";
import type { DrawingView } from "./view.js";
import { Scales } from "./scales.js";
import { drawSymbol, imageOf } from "./symbol-image.js";
import { thinned } from "./thinning.js";

/** How many symbols to draw before looking whether anybody still waits for them. */
const CHUNK = 100;
/** How many images of symbols are kept. */
const MOST_IMAGES = 200;

type Drawn = DrawnReport<SymbolReport>;

/** The lowest first. The order does not depend on the image, so that images fit to each other. */
const inOrder = (reports: readonly Drawn[]): readonly Drawn[] =>
  reports.toSorted(
    ({ report: a }, { report: b }) =>
      a.rank - b.rank || a.time - b.time || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

/** A box, and the pixel of it that is at the place of its report. */
interface Box extends Size {
  readonly anchor: readonly [x: number, y: number];
}

const middleOf = ({ width, height }: Size): Box => ({
  width,
  height,
  anchor: [width / 2, height / 2],
});

/** The box of the image of a symbol. */
const imageBox = ({ size, anchor }: SymbolReport): Box => ({
  ...middleOf(size),
  ...(anchor !== undefined && { anchor }),
});

/** Finds where a box of a report begins. */
function cornersOf(
  view: DrawingView,
): (report: SymbolReport, box: Box) => readonly [left: number, top: number] {
  const toPixel = pixelsOf(view);
  return ({ geometry: { coordinates } }, { anchor: [x, y] }) => {
    const [longitude = 0, latitude = 0] = coordinates;
    const [left, top] = toPixel(longitude, latitude);
    // On whole pixels, so that lines are sharp.
    return [Math.round(left - x * view.pixelRatio), Math.round(top - y * view.pixelRatio)];
  };
}

/** Finds where north is for a symbol, in whole degrees, so that not each has an image of its own. */
function northFor(view: DrawingView): (report: SymbolReport) => number {
  const northAt = northOf(view);
  return ({ hasDirection = false, geometry: { coordinates } }) => {
    const [longitude = 0, latitude = 0] = coordinates;
    return hasDirection ? Math.round(northAt(longitude, latitude)) % 360 : 0;
  };
}

/** Draws symbols, and keeps the images of those that many reports have. */
class SymbolImages {
  readonly #kept = new Map<string, OffscreenCanvas>();

  draw(
    context: OffscreenCanvasRenderingContext2D,
    { symbol, imageKey }: SymbolReport,
    [left, top]: readonly [number, number],
    north: number,
    pixelRatio: number,
  ): void {
    if (imageKey === undefined) {
      context.save();
      context.translate(left, top);
      context.scale(pixelRatio, pixelRatio);
      drawSymbol(context, symbol(north));
      context.restore();
      return;
    }
    const key = `${pixelRatio} ${north} ${imageKey}`;
    let image = this.#kept.get(key);
    if (image === undefined) {
      if (this.#kept.size >= MOST_IMAGES) {
        this.#kept.clear();
      }
      image = imageOf(symbol(north), pixelRatio);
      this.#kept.set(key, image);
    }
    context.drawImage(image, left, top);
  }
}

/**
 * Makes the painter of a layer of symbols, such as those of stations or navaids. A symbol is drawn over
 * those of a lower rank, and looks the same in the images beside each other.
 *
 * @param room - The room that each needs, in pixels. One that has less is not drawn. Without it, all
 * are drawn, also over each other.
 */
export function symbolPainter(room?: Size): SymbolPainter {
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
      for (const report of shown) {
        const { width, height, anchor } = imageBox(report);
        const [x, y] = anchor;
        reach = Math.max(reach, x, width - x, y, height - y);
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
      const northAt = northFor(view);
      for (const [index, { report }] of drawnOf(reports, view).entries()) {
        if (index > 0 && index % CHUNK === 0) {
          await yieldToMessages();
          signal.throwIfAborted();
        }
        const corner = cornerOf(report, imageBox(report));
        // Beyond the edge of a map there is no place.
        if (corner.every(Number.isFinite)) {
          images.draw(context, report, corner, northAt(report), view.pixelRatio);
        }
      }
      return context.canvas;
    },
    idsAt: (reports, view, { i, j, count }) => {
      const cornerOf = cornersOf(view);
      return drawnOf(reports, view)
        .toReversed()
        .filter(({ report }) => {
          const box = room === undefined ? imageBox(report) : middleOf(room);
          const { width, height } = box;
          const [left, top] = cornerOf(report, box);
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
