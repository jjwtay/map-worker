import type { AreaReport, Painter } from "../drawing-types.js";
import { areasAt, drawAreas, reachOf } from "./area-drawing.js";
import { labelSize } from "./label.js";
import { placeLabels } from "./label-layout.js";
import { Scales } from "./scales.js";

/**
 * Makes the painter of a layer of areas. Their texts never cover each other, and one is only drawn
 * where its area has room for it.
 */
export function areaPainter(): Painter<AreaReport> {
  let shown: readonly AreaReport[] = [];
  let reach = 0;
  const labels = new Scales((scale) => placeLabels(shown, scale, labelSize));
  return {
    show: (reports) => {
      shown = [...reports];
      reach = reachOf(shown);
      labels.clear();
    },
    reach: () => reach,
    draw: async (reports, view, signal) => drawAreas(reports, view, labels.of(view), signal),
    idsAt: areasAt,
  };
}
