/** Makes borders simpler, and those that two areas share the same way in both. */

export type Position = readonly [x: number, y: number];
/** The first position is the last one too. */
export type Ring = readonly Position[];

const keyOf = ([x, y]: Position): string => `${x.toFixed(5)},${y.toFixed(5)}`;

/** The square of the distance of a position from the line between two others. */
function distance([x, y]: Position, [ax, ay]: Position, [bx, by]: Position): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
  const near = Math.max(0, Math.min(1, share));
  return (x - ax - near * dx) ** 2 + (y - ay - near * dy) ** 2;
}

/** Leaves out what is not further than `error` from the line without it (Douglas and Peucker). */
function simpler(line: Ring, error: number): Ring {
  const kept = new Set([0, line.length - 1]);
  const waiting: (readonly [from: number, to: number])[] = [[0, line.length - 1]];
  for (let part = waiting.pop(); part !== undefined; part = waiting.pop()) {
    const [from, to] = part;
    const [first, last] = [line[from], line[to]];
    let [furthest, most] = [-1, error * error];
    for (let index = from + 1; index < to; index += 1) {
      const position = line[index];
      const far = position && first && last ? distance(position, first, last) : 0;
      if (far > most) {
        [furthest, most] = [index, far];
      }
    }
    if (furthest !== -1) {
      kept.add(furthest);
      waiting.push([from, furthest], [furthest, to]);
    }
  }
  return line.filter((_, index) => kept.has(index));
}

/** The same for a line and for the one the other way round. */
function eitherWay(line: Ring, error: number): Ring {
  const [first, second, last, beforeLast] = [line[0], line[1], line.at(-1), line.at(-2)];
  const [a, b] = [
    [first, second],
    [last, beforeLast],
  ].map((ends) => ends.map((end) => (end ? keyOf(end) : "")).join(" "));
  return (a ?? "") <= (b ?? "")
    ? simpler(line, error)
    : simpler(line.toReversed(), error).toReversed();
}

/** Makes a function that makes the rings of a map simpler, which has to know all of them before. */
export function simplifier(rings: Iterable<Ring>, error: number): (ring: Ring) => Ring {
  const neighbors = new Map<string, Set<string>>();
  for (const ring of rings) {
    const keys = ring.map(keyOf);
    for (let index = 1; index < keys.length; index += 1) {
      const [a = "", b = ""] = [keys[index - 1], keys[index]];
      if (a !== b) {
        neighbors.set(a, (neighbors.get(a) ?? new Set()).add(b));
        neighbors.set(b, (neighbors.get(b) ?? new Set()).add(a));
      }
    }
  }
  /** Where borders meet, which has to stay. */
  const isJunction = (key: string): boolean => (neighbors.get(key)?.size ?? 0) > 2;

  return (ring) => {
    const open = ring.slice(0, -1);
    const keys = open.map(keyOf);
    // Without a junction, it begins at the same position in every area that has it.
    const least = keys.reduce((best, key, index) => (key < (keys[best] ?? "") ? index : best), 0);
    const found = keys.findIndex(isJunction);
    const start = found === -1 ? least : found;
    const turned = [...open.slice(start), ...open.slice(0, start + 1)];
    const lines: Position[][] = [[]];
    for (const [index, position] of turned.entries()) {
      lines.at(-1)?.push(position);
      if (index > 0 && index < turned.length - 1 && isJunction(keyOf(position))) {
        lines.push([position]);
      }
    }
    return lines.flatMap((line, index) => eitherWay(line, error).slice(index === 0 ? 0 : 1));
  };
}
