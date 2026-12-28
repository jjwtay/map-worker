/** Finds where the text of an area goes: once for all of it, so that it is the same in every image. */
import type { BoundingBox, FeatureGeometry } from "@map-worker/core/plugin";

export type Position = readonly [x: number, y: number];
type Line = readonly Position[];

/** Where a text can go, in degrees. */
export interface LabelPlace {
  /** The best one first. All are in the area, or on the line. */
  readonly places: readonly Position[];
  /** The box around the part that it is in. A text that is larger has no room. */
  readonly box: BoundingBox;
  /** Whether the text is on a line, which it can reach past. */
  readonly isLine: boolean;
}

/** How many lines from west to east are looked at. */
const ROWS = 15;
/** Where to look between two edges on such a line. */
const COLUMNS = [1 / 2, 1 / 4, 3 / 4] as const;
/** Where to look on a line, as shares of its length. */
const SHARES = [1 / 2, 1 / 4, 3 / 4, 1 / 8, 7 / 8, 3 / 8, 5 / 8] as const;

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

/** Places inside on some lines, the one that is the furthest from every edge first. */
function insideOf(ring: Line, [, south, , north]: BoundingBox): readonly Position[] {
  const edges = edgesOf(ring);
  const places = Array.from({ length: ROWS }, (_, row) => {
    const y = south + ((north - south) * (row + 0.5)) / ROWS;
    const crossings = edges
      .filter(([[, from], [, to]]) => from > y !== to > y)
      .map(([[ax, ay], [bx, by]]) => ax + ((y - ay) / (by - ay)) * (bx - ax))
      .toSorted((a, b) => a - b);
    return crossings.flatMap((x, index): Position[] => {
      const next = crossings[index + 1];
      return index % 2 === 1 || next === undefined
        ? []
        : COLUMNS.map((share) => [x + (next - x) * share, y]);
    });
  }).flat();
  return places
    .map((place) => ({ place, room: Math.min(...edges.map((edge) => distance(place, edge))) }))
    .toSorted((one, other) => other.room - one.room)
    .map(({ place }) => place);
}

/** The place after a share of the length of a line. */
function placeOn(line: Line, share: number): Position {
  const edges = edgesOf(line);
  const lengths = edges.map(([[ax, ay], [bx, by]]) => Math.hypot(bx - ax, by - ay));
  let left = lengths.reduce((sum, length) => sum + length, 0) * share;
  for (const [index, [[ax, ay], [bx, by]]] of edges.entries()) {
    const length = lengths[index] ?? 0;
    if (length > 0 && left <= length) {
      const part = left / length;
      return [ax + (bx - ax) * part, ay + (by - ay) * part];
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

/** Finds the places for a text: in an area that is filled, and otherwise on the line. */
export function labelPlace(
  geometry: FeatureGeometry,
  isFilled: boolean = isAreaGeometry(geometry),
): LabelPlace {
  const [largest = { line: [], box: [0, 0, 0, 0] as const }] = partsOf(geometry)
    .map((line) => ({ line, box: boxOf(line) }))
    .toSorted((a, b) => sizeOf(b.box) - sizeOf(a.box));
  const { line, box } = largest;
  const inside = isFilled && isAreaGeometry(geometry) ? insideOf(line, box) : [];
  const isLine = inside.length === 0;
  return { places: isLine ? SHARES.map((share) => placeOn(line, share)) : inside, box, isLine };
}
