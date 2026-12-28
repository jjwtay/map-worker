/** Finds where the text of an area goes: once for all of it, so that it is the same in every image. */
import type { BoundingBox, FeatureGeometry } from "@map-worker/core/plugin";

type Position = readonly [x: number, y: number];
type Line = readonly Position[];

/** Where a text goes, in degrees. */
export interface LabelPlace {
  readonly at: Position;
  /** The box around the part that it is in. A text that is larger has no room. */
  readonly box: BoundingBox;
}

/** How many lines from west to east are looked at. */
const ROWS = 15;

const lineOf = (positions: readonly (readonly number[])[]): Line =>
  positions.map(([x = 0, y = 0]) => [x, y]);

function boxOf(line: Line): BoundingBox {
  return line.reduce<BoundingBox>(
    ([west, south, east, north], [x, y]) => [
      Math.min(west, x),
      Math.min(south, y),
      Math.max(east, x),
      Math.max(north, y),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
}

const sizeOf = ([west, south, east, north]: BoundingBox): number => (east - west) * (north - south);

/** Each two positions of a line that follow each other. */
const edgesOf = (line: Line): readonly (readonly [Position, Position])[] =>
  line.flatMap((from, index) => {
    const to = line[index + 1];
    return to === undefined ? [] : [[from, to] as const];
  });

function distance([x, y]: Position, [[ax, ay], [bx, by]]: readonly [Position, Position]): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
  const near = Math.max(0, Math.min(1, share));
  return Math.hypot(x - ax - near * dx, y - ay - near * dy);
}

/** The place that is the furthest from every edge, of the middles of what is inside on some lines. */
function insideOf(ring: Line, [, south, , north]: BoundingBox): Position | undefined {
  const edges = edgesOf(ring);
  const middles = Array.from({ length: ROWS }, (_, row) => {
    const y = south + ((north - south) * (row + 0.5)) / ROWS;
    const crossings = edges
      .filter(([[, from], [, to]]) => from > y !== to > y)
      .map(([[ax, ay], [bx, by]]) => ax + ((y - ay) / (by - ay)) * (bx - ax))
      .toSorted((a, b) => a - b);
    return crossings.flatMap((x, index): Position[] => {
      const next = crossings[index + 1];
      return index % 2 === 1 || next === undefined ? [] : [[(x + next) / 2, y]];
    });
  }).flat();
  let best: Position | undefined;
  let furthest = 0;
  for (const middle of middles) {
    const nearest = Math.min(...edges.map((edge) => distance(middle, edge)));
    if (nearest > furthest) {
      [best, furthest] = [middle, nearest];
    }
  }
  return best;
}

/** The place after half of the length of a line. */
function halfOf(line: Line): Position {
  const edges = edgesOf(line);
  const lengths = edges.map(([[ax, ay], [bx, by]]) => Math.hypot(bx - ax, by - ay));
  let left = lengths.reduce((sum, length) => sum + length, 0) / 2;
  for (const [index, [[ax, ay], [bx, by]]] of edges.entries()) {
    const length = lengths[index] ?? 0;
    if (length > 0 && left <= length) {
      const share = left / length;
      return [ax + (bx - ax) * share, ay + (by - ay) * share];
    }
    left -= length;
  }
  return line[0] ?? [0, 0];
}

/** The outer rings, or the lines. */
function partsOf(geometry: FeatureGeometry): readonly Line[] {
  switch (geometry.type) {
    case "Point":
      return [lineOf([geometry.coordinates])];
    case "MultiPoint":
    case "LineString":
      return [lineOf(geometry.coordinates)];
    case "MultiLineString":
      return geometry.coordinates.map(lineOf);
    case "Polygon":
      return geometry.coordinates.slice(0, 1).map(lineOf);
    case "MultiPolygon":
      return geometry.coordinates.flatMap((rings) => rings.slice(0, 1).map(lineOf));
  }
}

export const isAreaGeometry = ({ type }: FeatureGeometry): boolean =>
  type === "Polygon" || type === "MultiPolygon";

export function labelPlace(geometry: FeatureGeometry): LabelPlace {
  const [largest = { line: [], box: [0, 0, 0, 0] as const }] = partsOf(geometry)
    .map((line) => ({ line, box: boxOf(line) }))
    .toSorted((a, b) => sizeOf(b.box) - sizeOf(a.box));
  const { line, box } = largest;
  const inside = isAreaGeometry(geometry) ? insideOf(line, box) : undefined;
  return { at: inside ?? halfOf(line), box };
}
