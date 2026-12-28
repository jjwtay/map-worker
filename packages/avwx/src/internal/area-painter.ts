import { type DrawingView, resolutionOf } from "@map-worker/features/drawing";

import { areasAt, drawAreas, reachOf } from "./area-drawing.js";
import { labelSize } from "./label.js";
import { type Labels, placeLabels } from "./label-layout.js";
import type { Painter } from "./painter.js";
import type { AreaReport } from "./report.js";

/** For how many scales the places of the texts are kept. */
const MOST_SCALES = 40;

/** Makes the painter of a layer of areas, with their texts. */
export function areaPainter(): Painter<AreaReport> {
  let shown: readonly AreaReport[] = [];
  let reach = 0;
  const kept = new Map<string, Labels>();

  /** Where the texts go at a scale: the same for all images that have it. */
  const labelsOf = (view: DrawingView): Labels => {
    const { crs } = view;
    // The images beside each other can differ in the last digits.
    const resolution = Number(resolutionOf(view).toPrecision(6));
    const key = `${crs} ${resolution}`;
    const before = kept.get(key);
    if (before !== undefined) {
      return before;
    }
    if (kept.size >= MOST_SCALES) {
      kept.clear();
    }
    const labels = placeLabels(shown, { crs, resolution }, labelSize);
    kept.set(key, labels);
    return labels;
  };

  return {
    show: (reports) => {
      shown = [...reports];
      reach = reachOf(shown);
      kept.clear();
    },
    reach: () => reach,
    draw: async (reports, view, signal) => drawAreas(reports, view, labelsOf(view), signal),
    idsAt: areasAt,
  };
}
