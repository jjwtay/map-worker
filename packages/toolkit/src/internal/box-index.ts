import type { BoundingBox } from "@map-worker/core/plugin";

/** Cells of the finest level are 0.0003 degrees, or 38 meters at the equator. */
const FINEST = 20;
const WORLD = 360;
/** More than the number of columns of the finest level. */
const ROW = 2 ** 21;

function levelOf([west, south, east, north]: BoundingBox): number {
  const size = Math.max(east - west, north - south);
  let level = 0;
  while (level < FINEST && WORLD / 2 ** (level + 1) >= size) {
    level += 1;
  }
  return level;
}

/** The column or row of a coordinate. What is outside of the world is in the cells at its edge. */
function cellOf(value: number, level: number): number {
  const count = 2 ** level;
  return Math.max(0, Math.min(count - 1, Math.floor(((value + WORLD / 2) / WORLD) * count)));
}

function keyOf([west, south]: BoundingBox, level: number): number {
  return cellOf(west, level) * ROW + cellOf(south, level);
}

export function overlaps(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}

interface Boxed {
  readonly box: BoundingBox;
}

/**
 * Finds what is in a box, and can change at any time. Each item is in one cell: that of its
 * southwest corner, in the finest grid whose cells are not smaller than the item. So an item that
 * reaches into a box begins at most one cell before it.
 */
export class BoxIndex<T extends Boxed> {
  readonly #levels = new Map<number, Map<number, Set<T>>>();

  add(item: T): void {
    const level = levelOf(item.box);
    const cells = this.#levels.get(level) ?? new Map<number, Set<T>>();
    this.#levels.set(level, cells);
    const key = keyOf(item.box, level);
    const cell = cells.get(key) ?? new Set<T>();
    cells.set(key, cell);
    cell.add(item);
  }

  delete(item: T): void {
    const level = levelOf(item.box);
    const cells = this.#levels.get(level);
    const key = keyOf(item.box, level);
    const cell = cells?.get(key);
    cell?.delete(item);
    if (cell?.size === 0) {
      cells?.delete(key);
    }
  }

  /** The items that touch the box, in no order. */
  search(box: BoundingBox): readonly T[] {
    const found: T[] = [];
    for (const [level, cells] of this.#levels) {
      for (const cell of cellsIn(cells, level, box)) {
        for (const item of cell) {
          if (overlaps(item.box, box)) {
            found.push(item);
          }
        }
      }
    }
    return found;
  }
}

function* cellsIn<T>(
  cells: ReadonlyMap<number, ReadonlySet<T>>,
  level: number,
  [west, south, east, north]: BoundingBox,
): Iterable<ReadonlySet<T>> {
  const size = WORLD / 2 ** level;
  const [left, bottom] = [cellOf(west - size, level), cellOf(south - size, level)];
  const [right, top] = [cellOf(east, level), cellOf(north, level)];
  if ((right - left + 1) * (top - bottom + 1) > cells.size) {
    yield* cells.values();
    return;
  }
  for (let column = left; column <= right; column += 1) {
    for (let row = bottom; row <= top; row += 1) {
      const cell = cells.get(column * ROW + row);
      if (cell !== undefined) {
        yield cell;
      }
    }
  }
}
