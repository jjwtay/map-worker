import { areaPainter, type Painter } from "@map-worker/toolkit/drawing";
import type { DrawnReport } from "@map-worker/toolkit/live";

import type { AlertReport, PlacedAlert } from "./reports.js";

/** Those with a shape, the most severe one last, which is on top. Of the same rank, the newer one is. */
const inOrder = (drawn: readonly DrawnReport<AlertReport>[]): readonly DrawnReport<PlacedAlert>[] =>
  drawn
    .flatMap(({ wkb, report }) => (report.geometry === null ? [] : [{ wkb, report }]))
    .toSorted(
      ({ report: a }, { report: b }) =>
        a.style.rank - b.style.rank || a.sentAt - b.sentAt || (a.id < b.id ? -1 : 1),
    );

/** Makes the painter of a layer of alerts. */
export function alertPainter(): Painter<AlertReport> {
  const areas = areaPainter();
  return {
    show: (reports) =>
      areas.show([...reports].flatMap((report) => (report.geometry === null ? [] : [report]))),
    reach: areas.reach,
    draw: async (reports, view, signal) => areas.draw(inOrder(reports), view, signal),
    idsAt: (reports, view, pixel) => areas.idsAt(inOrder(reports), view, pixel),
    labels: areas.labels,
  };
}
