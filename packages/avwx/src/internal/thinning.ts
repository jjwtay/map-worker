/** Chooses which symbols are drawn when there are more than there is room for. */
import { projectionOf } from "@map-worker/features/drawing";

import type { SymbolReport } from "./report.js";
import type { Scale } from "./scales.js";

export interface Size {
  readonly width: number;
  readonly height: number;
}

const byName = ({ id: a }: SymbolReport, { id: b }: SymbolReport): number =>
  a < b ? -1 : a > b ? 1 : 0;

/**
 * Gives the ids of the reports that are drawn at a scale, so that none is in the box of `size` pixels
 * of another. It chooses from **all** reports of a layer, and not only from those in an image, so that
 * the images beside each other fit. Those in `preferred` go first, and then all go by their ids, so
 * that new weather does not change which stations are there.
 */
export function thinned(
  reports: Iterable<SymbolReport>,
  { crs, resolution }: Scale,
  { width, height }: Size,
  preferred: ReadonlySet<string>,
): ReadonlySet<string> {
  const projection = projectionOf(crs);
  const all = [...reports].toSorted(byName);
  const chosen = new Set<string>();
  /** What is chosen, in cells of the size of a box: only the cells around one can have a neighbor. */
  const cells = new Map<string, (readonly [x: number, y: number])[]>();
  for (const { id, geometry } of [
    ...all.filter((report) => preferred.has(report.id)),
    ...all.filter((report) => !preferred.has(report.id)),
  ]) {
    const [longitude = 0, latitude = 0] = geometry.coordinates;
    const x = projection.x(longitude) / resolution;
    const y = projection.y(latitude) / resolution;
    const [column, row] = [Math.floor(x / width), Math.floor(y / height)];
    const isCovered = [-1, 0, 1].some((right) =>
      [-1, 0, 1].some((up) =>
        cells
          .get(`${column + right} ${row + up}`)
          ?.some(
            ([otherX, otherY]) => Math.abs(otherX - x) < width && Math.abs(otherY - y) < height,
          ),
      ),
    );
    if (!isCovered) {
      chosen.add(id);
      const key = `${column} ${row}`;
      const cell = cells.get(key);
      if (cell === undefined) {
        cells.set(key, [[x, y]]);
      } else {
        cell.push([x, y]);
      }
    }
  }
  return chosen;
}
