/** On which side of a line a position is, without errors by rounding. */

/** By how much the usual calculation can be wrong, for each unit of its two products. */
const ERROR = 3.3306690738754716e-16;
/** Splits a number into two halves of its digits. */
const SPLIT = 2 ** 27 + 1;

/** Adds what is lost by rounding to the parts of a sum. The largest part is the last. */
function add(parts: number[], value: number): void {
  let sum = value;
  for (const [index, part] of parts.entries()) {
    const next = sum + part;
    const rest = next - sum;
    parts[index] = sum - (next - rest) + (part - rest);
    sum = next;
  }
  parts.push(sum);
}

function addProduct(parts: number[], a: number, b: number): void {
  const product = a * b;
  const highA = SPLIT * a - (SPLIT * a - a);
  const highB = SPLIT * b - (SPLIT * b - b);
  const [lowA, lowB] = [a - highA, b - highB];
  add(parts, lowA * lowB - (product - highA * highB - lowA * highB - highA * lowB));
  add(parts, product);
}

/**
 * Gives a number above 0 when the position `x`, `y` is on the left of the line from `a` to `b`,
 * under 0 on the right, and 0 on the line.
 */
export function sideOf(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  x: number,
  y: number,
): number {
  const [left, right] = [(ax - x) * (by - y), (ay - y) * (bx - x)];
  const usual = left - right;
  if (Math.abs(usual) > ERROR * (Math.abs(left) + Math.abs(right))) {
    return usual;
  }
  return exactSide(ax, ay, bx, by, [[x, y]]);
}

/** The sum of the sides of some positions, whose sign is exact. */
function exactSide(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  positions: readonly (readonly [x: number, y: number])[],
): number {
  const parts: number[] = [];
  for (const [x, y] of positions) {
    addProduct(parts, ax, by);
    addProduct(parts, -ax, y);
    addProduct(parts, -x, by);
    addProduct(parts, -ay, bx);
    addProduct(parts, ay, x);
    addProduct(parts, y, bx);
  }
  return signOf(parts);
}

/** The largest part, which has the sign of the sum. */
function signOf(parts: readonly number[]): number {
  return parts.findLast((part) => part !== 0) ?? 0;
}

/**
 * The same as `sideOf` for the middle between two positions, which need not be a number that there
 * is.
 */
export function sideOfMiddle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  px: number,
  py: number,
  qx: number,
  qy: number,
): number {
  const [p, q] = [sideOf(ax, ay, bx, by, px, py), sideOf(ax, ay, bx, by, qx, qy)];
  return (p >= 0 && q >= 0) || (p <= 0 && q <= 0)
    ? p + q
    : exactSide(ax, ay, bx, by, [
        [px, py],
        [qx, qy],
      ]);
}

/** Whether a number is larger than the middle between two others. */
export function isAboveMiddle(value: number, p: number, q: number): boolean {
  if (value > p === value > q) {
    return value > p;
  }
  const parts: number[] = [];
  for (const part of [value, value, -p, -q]) {
    add(parts, part);
  }
  return signOf(parts) > 0;
}
