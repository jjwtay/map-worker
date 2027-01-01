import type { AreaReport, Painter } from "../drawing-types.js";
import type { LabelLayout, MapLabel } from "../label-types.js";
import { areasAt, drawAreas, reachOf } from "./area-drawing.js";
import { labelsIn } from "./label-data.js";
import { drawLabels } from "./label-drawing.js";
import { placeLabels } from "./label-layout.js";
import { areaLabel } from "./map-label.js";
import { Scales } from "./scales.js";

/**
 * Makes the painter of a layer of areas. Their texts never cover each other, and one is only drawn
 * where its area has room for it.
 */
export function areaPainter(): Painter<AreaReport> {
  let labels: readonly MapLabel[] = [];
  let reach = 0;
  const layouts = new Scales((scale): LabelLayout => ({
    labels,
    scale,
    spots: placeLabels(labels, scale),
  }));
  return {
    show: (reports) => {
      const shown = [...reports];
      labels = shown.map(areaLabel);
      reach = reachOf(shown);
      layouts.clear();
    },
    reach: () => reach,
    draw: async (reports, view, signal) => {
      const context = await drawAreas(reports, view, signal);
      const texts = reports.map(({ report: { id, style } }) => ({ ...style, id }));
      drawLabels(context, texts, layouts.of(view).spots, view);
      return context.canvas;
    },
    idsAt: areasAt,
    labels: (view) => labelsIn(layouts.of(view), view),
  };
}
