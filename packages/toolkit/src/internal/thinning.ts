/** Chooses which symbols are drawn when there are more than there is room for. */
import type { Scale, Size } from "../drawing-types.js";
import type { SymbolReport } from "../symbol-types.js";
import { projectionOf } from "./projection.js";
import { boxAround, TakenRoom } from "./taken-room.js";

const byName = ({ id: a }: SymbolReport, { id: b }: SymbolReport): number =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * Gives the ids of the reports that are drawn at a scale, so that none is in the box of `size` pixels
 * of another. It chooses from **all** reports of a layer, and not only from those in an image, so that
 * the images beside each other fit. Those in `preferred` go first, and then all go by their ids, so
 * that new reports do not change which of the others are there.
 */
export function thinned(
  reports: Iterable<SymbolReport>,
  scale: Scale,
  size: Size,
  preferred: ReadonlySet<string>,
): ReadonlySet<string> {
  const { project } = projectionOf(scale);
  const { resolution } = scale;
  const all = [...reports].toSorted(byName);
  const chosen = new Set<string>();
  const taken = new TakenRoom(size);
  for (const { id, geometry } of [
    ...all.filter((report) => preferred.has(report.id)),
    ...all.filter((report) => !preferred.has(report.id)),
  ]) {
    const [longitude = 0, latitude = 0] = geometry.coordinates;
    const [x, y] = project(longitude, latitude);
    const box = boxAround(x / resolution, y / resolution, size);
    if (taken.isFree(box)) {
      chosen.add(id);
      taken.add(box);
    }
  }
  return chosen;
}
