/** Shapes to compare with each other. `write-answers.ts` asks PostGIS what is true of them. */
import type { FeatureGeometry } from "@map-worker/core/plugin";

type Position = readonly [x: number, y: number];

const point = (...position: Position): FeatureGeometry => ({
  type: "Point",
  coordinates: position,
});
const line = (...positions: readonly Position[]): FeatureGeometry => ({
  type: "LineString",
  coordinates: positions,
});
const ring = (...positions: readonly Position[]): readonly Position[] => [
  ...positions,
  ...positions.slice(0, 1),
];
const box = (west: number, south: number, east: number, north: number): readonly Position[] =>
  ring([west, south], [east, south], [east, north], [west, north]);
const polygon = (...rings: readonly (readonly Position[])[]): FeatureGeometry => ({
  type: "Polygon",
  coordinates: rings,
});
const multiPolygon = (
  ...polygons: readonly (readonly (readonly Position[])[])[]
): FeatureGeometry => ({ type: "MultiPolygon", coordinates: polygons });

/** Whose positions are often on those or on the edges of others. */
export const SHAPES: Readonly<Record<string, FeatureGeometry>> = {
  "point inside": point(5, 5),
  "point on an edge": point(10, 5),
  "point on a corner": point(10, 10),
  "point far away": point(50, 50),
  "point on a slope": point(0.3, 0.1),
  "some points": {
    type: "MultiPoint",
    coordinates: [
      [5, 5],
      [50, 50],
    ],
  },
  "points on edges": {
    type: "MultiPoint",
    coordinates: [
      [10, 5],
      [0, 5],
    ],
  },
  "line inside": line([2, 2], [8, 3]),
  "line through": line([-5, 5], [15, 5]),
  "line along an edge": line([10, 2], [10, 8]),
  "line longer than an edge": line([10, -5], [10, 15]),
  "line that ends on an edge": line([10, 5], [15, 5]),
  "line from edge to edge": line([0, 5], [10, 5]),
  "line inside that touches the edge": line([5, 1], [10, 5], [5, 9]),
  "line at a corner": line([5, 15], [15, 5]),
  "line on a slope": line([0, 0], [0.9, 0.3]),
  "part of the line on a slope": line([0.3, 0.1], [0.6, 0.2]),
  "line in the hole": line([4.5, 4.5], [5.5, 5.5]),
  "line across the hole": line([1, 5], [9, 5]),
  "line on the edge of the hole": line([4, 4], [6, 4]),
  "closed line": line(...box(0, 0, 10, 10)),
  "two lines": {
    type: "MultiLineString",
    coordinates: [
      [
        [2, 2],
        [3, 3],
      ],
      [
        [20, 0],
        [20, 10],
      ],
    ],
  },
  square: polygon(box(0, 0, 10, 10)),
  "the same square from another corner": polygon(ring([10, 10], [0, 10], [0, 5], [0, 0], [10, 0])),
  "square inside": polygon(box(2, 2, 8, 8)),
  "square inside at an edge": polygon(box(0, 2, 4, 8)),
  "neighbor with an edge": polygon(box(10, 0, 20, 10)),
  "neighbor with a part of an edge": polygon(box(10, 3, 20, 7)),
  "neighbor at a corner": polygon(box(10, 10, 20, 20)),
  "square that overlaps": polygon(box(5, 5, 15, 15)),
  "square around all": polygon(box(-20, -20, 30, 30)),
  "square far away": polygon(box(40, 40, 60, 60)),
  "square with a hole": polygon(box(0, 0, 10, 10), box(4, 4, 6, 6)),
  "square that fills the hole": polygon(box(4, 4, 6, 6)),
  "square in the hole": polygon(box(4.5, 4.5, 5.5, 5.5)),
  "square across the hole": polygon(box(3, 4.5, 7, 5.5)),
  "cross through the square": polygon(box(-5, 4, 15, 6)),
  "triangle below a slope": polygon(ring([0, 0], [0.9, 0], [0.9, 0.3])),
  "triangle above a slope": polygon(ring([0, 0], [0.9, 0.3], [0, 0.3])),
  "triangle below another slope": polygon(ring([0.1, 0.1], [0.7, 0.1], [0.7, 0.3])),
  "triangle above another slope": polygon(ring([0.1, 0.1], [0.7, 0.3], [0.1, 0.3])),
  "two squares": multiPolygon([box(0, 0, 4, 10)], [box(6, 0, 10, 10)]),
  "two squares with an edge between": multiPolygon([box(0, 0, 10, 4)], [box(0, 6, 10, 10)]),
  "island in the hole": multiPolygon(
    [box(0, 0, 10, 10), box(3, 3, 7, 7)],
    [box(4.5, 4.5, 5.5, 5.5)],
  ),
  horseshoe: polygon(ring([0, 0], [10, 0], [10, 10], [7, 10], [7, 3], [3, 3], [3, 10], [0, 10])),
  "square between the horseshoe": polygon(box(4, 4, 6, 9)),
  "square in the gap of the horseshoe": polygon(box(3, 3, 7, 10)),
};

/** Those near each other, for distances. */
export const PLACES: Readonly<Record<string, FeatureGeometry>> = {
  tower: point(5.1, 52.1),
  "tower next to it": point(5.105, 52.103),
  road: line([5.09, 52.11], [5.13, 52.115], [5.14, 52.09]),
  "road to the north": line([5.12, 52.12], [5.12, 52.2]),
  field: polygon(ring([5.11, 52.095], [5.12, 52.094], [5.121, 52.101], [5.112, 52.102])),
  "field around the tower": polygon(box(5.095, 52.095, 5.106, 52.106)),
  towers: {
    type: "MultiPoint",
    coordinates: [
      [5.2, 52.1],
      [5.08, 52.07],
    ],
  },
  "city far away": point(4.9, 52.37),
  "country far away": point(-3.7, 40.4),
  "west of the antimeridian": point(179.99, -16.8),
  "east of the antimeridian": point(-179.98, -16.81),
  "field east of the antimeridian": polygon(box(-179.99, -16.85, -179.97, -16.82)),
  "near the pole": point(10, 89.95),
  "beyond the pole": point(-170, 89.96),
  "at the pole": point(0, 90),
};

/** The same numbers each time, from 0 up to 1. */
export function randomNumbers(start: number): () => number {
  let seed = start;
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const isFlat = ([a, b, c]: readonly [Position, Position, Position]): boolean =>
  (b[0] - a[0]) * (c[1] - a[1]) === (b[1] - a[1]) * (c[0] - a[0]);

const triangle = (next: () => Position): readonly Position[] => {
  let corners = [next(), next(), next()] as const;
  while (isFlat(corners)) {
    corners = [next(), next(), next()];
  }
  return ring(...corners);
};

/** Lines, polygons and points on a small grid, so that they often touch, or lie on each other. */
function onGrid(): readonly FeatureGeometry[] {
  const random = randomNumbers(29);
  const whole = (from: number, to: number): number => from + Math.floor(random() * (to - from + 1));
  const position = (): Position => [whole(0, 6), whole(0, 6)];
  const different = (from: Position): Position => {
    let to = position();
    while (to[0] === from[0] && to[1] === from[1]) {
      to = position();
    }
    return to;
  };
  const kinds: readonly (() => FeatureGeometry)[] = [
    () => polygon(triangle(position)),
    () => {
      const [west, south] = [whole(0, 4), whole(0, 4)];
      return polygon(box(west, south, whole(west + 1, 6), whole(south + 1, 6)));
    },
    () =>
      polygon(
        box(0, 0, 6, 6),
        triangle(() => [whole(1, 5), whole(1, 5)]),
      ),
    () => {
      const middle = whole(1, 3);
      return multiPolygon(
        [box(0, whole(0, 2), middle, whole(3, 6))],
        [box(whole(middle + 1, 5), whole(0, 2), 6, whole(3, 6))],
      );
    },
    () => {
      const start = position();
      const middle = different(start);
      return line(start, middle, different(middle));
    },
    () => {
      const start = position();
      return line(start, different(start));
    },
    () => ({ type: "MultiPoint", coordinates: [position(), position()] }),
  ];
  return Array.from({ length: 140 }, (_, index) => kinds[index % kinds.length]?.() ?? point(0, 0));
}

export const GRID: Readonly<Record<string, FeatureGeometry>> = Object.fromEntries(
  onGrid().map((geometry, index) => [`${index}`, geometry]),
);
