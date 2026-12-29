/**
 * Whether one geometry is within another: it has no position outside of it, and their insides share
 * some. The inside of a line is all but its ends.
 *
 * An edge can only go from the inside to the outside where it crosses another, or at a position of
 * the other geometry. So it is cut at those, and all of a piece is on the same side. Nothing is
 * calculated that has to be rounded.
 */
import { overlaps } from "./box-index.js";
import { EdgeTree } from "./edge-tree.js";
import { boxOfEdge, type Edge, type Edges, isCrossedFrom, meet, type Position } from "./edges.js";
import { isAboveMiddle, sideOf, sideOfMiddle } from "./side.js";

/** Edges that can be searched. */
export interface Prepared extends Edges {
  readonly tree: EdgeTree;
}

/** More than what is lost when the middle of two positions is rounded, in degrees. */
const ROUNDING = 1e-12;

export function prepareEdges(edges: Edges): Prepared {
  return { ...edges, tree: new EdgeTree(edges.edges) };
}

/** Whether a position that is not on an edge is inside of an area. */
export function isInside(position: Position, { tree }: Prepared): boolean {
  const { x, y } = position;
  return tree.isInside({
    box: [x, y, x, y],
    isUnder: (latitude) => latitude > y,
    crosses: (edge) => isCrossedFrom(position, edge),
  });
}

/**
 * Whether the middle of a piece is inside of an area. When the piece is on an edge, it is about what
 * is just to the east of it, or to the north when it goes straight to the east.
 */
function isMiddleInside({ ax: px, ay: py, bx: qx, by: qy }: Edge, { tree }: Prepared): boolean {
  const [x, y] = [(px + qx) / 2, (py + qy) / 2];
  const isUnder = (latitude: number): boolean => isAboveMiddle(latitude, py, qy);
  return tree.isInside({
    box: [x - ROUNDING, y - ROUNDING, x + ROUNDING, y + ROUNDING],
    isUnder,
    crosses: ({ ax, ay, bx, by }) => {
      const isUp = isUnder(by);
      if (isUnder(ay) === isUp) {
        return false;
      }
      const side = sideOfMiddle(ax, ay, bx, by, px, py, qx, qy);
      return isUp ? side > 0 : side < 0;
    },
  });
}

/** Whether a position is inside of an area that has no tree, since it has few edges. */
export function isInsideEdges(position: Position, { edges }: Edges): boolean {
  let odd = false;
  for (const edge of edges) {
    odd = odd !== isCrossedFrom(position, edge);
  }
  return odd;
}

interface Cut {
  /** The parts of the edge between the positions of the other geometry. */
  readonly pieces: readonly Edge[];
  /** The edges of the other geometry on the same line. */
  readonly along: readonly Edge[];
}

/** Cuts an edge at the positions of a geometry. Gives `undefined` when it crosses an edge of it. */
function cut(edge: Edge, { tree }: Prepared): Cut | undefined {
  const { ax, ay, bx, by } = edge;
  const box = boxOfEdge(edge);
  const positions: Position[] = [
    { x: ax, y: ay },
    { x: bx, y: by },
  ];
  const along: Edge[] = [];
  const isCrossed = tree.some(box, (other) => {
    if (!overlaps(boxOfEdge(other), box)) {
      return false;
    }
    const a = sideOf(ax, ay, bx, by, other.ax, other.ay);
    const b = sideOf(ax, ay, bx, by, other.bx, other.by);
    if ((a > 0 && b < 0) || (a < 0 && b > 0)) {
      const start = sideOf(other.ax, other.ay, other.bx, other.by, ax, ay);
      const end = sideOf(other.ax, other.ay, other.bx, other.by, bx, by);
      return (start > 0 && end < 0) || (start < 0 && end > 0);
    }
    if (a === 0 && b === 0) {
      along.push(other);
    }
    for (const [side, x, y] of [
      [a, other.ax, other.ay],
      [b, other.bx, other.by],
    ] as const) {
      if (side === 0 && overlaps([x, y, x, y], box)) {
        positions.push({ x, y });
      }
    }
    return false;
  });
  if (isCrossed) {
    return undefined;
  }
  const inOrder = positions.toSorted((a, b) => a.x - b.x || a.y - b.y);
  const pieces = inOrder.flatMap(({ x, y }, index): readonly Edge[] => {
    const next = inOrder[index + 1];
    return next === undefined || (next.x === x && next.y === y)
      ? []
      : [{ ax: x, ay: y, bx: next.x, by: next.y }];
  });
  return { pieces, along };
}

/** Whether a piece is a part of one of the edges on its line. */
function isOn(piece: Edge, along: readonly Edge[]): boolean {
  const [west, south, east, north] = boxOfEdge(piece);
  return along.some((edge) => {
    const box = boxOfEdge(edge);
    return west >= box[0] && south >= box[1] && east <= box[2] && north <= box[3];
  });
}

function pointsAreWithin(points: Edges, other: Prepared): boolean {
  let isAnyInside = false;
  for (const { x, y } of points.starts) {
    let ends = 0;
    let isOnEdge = false;
    const point: Edge = { ax: x, ay: y, bx: x, by: y };
    other.tree.some([x, y, x, y], (edge) => {
      isOnEdge ||= meet(point, edge);
      ends += Number(edge.ax === x && edge.ay === y) + Number(edge.bx === x && edge.by === y);
      return false;
    });
    if (!isOnEdge && !(other.isArea && isInside({ x, y }, other))) {
      return false;
    }
    // Where an odd number of edges ends, a line does. That is not its inside.
    isAnyInside ||= other.isArea ? !isOnEdge : other.isPoint || ends % 2 === 0;
  }
  return isAnyInside;
}

/** Whether all edges are on edges of the other one. */
function isAlongLines({ edges }: Edges, line: Prepared): boolean {
  let hasLength = false;
  for (const edge of edges) {
    const found = cut(edge, line);
    // Where lines cross each other, it is a part of neither.
    if (found === undefined || !found.pieces.every((piece) => isOn(piece, found.along))) {
      return false;
    }
    hasLength ||= found.pieces.length > 0;
  }
  return hasLength;
}

/** Whether a line has no part outside of an area, and one that is not on its edges. */
function isLineInArea({ edges }: Edges, area: Prepared): boolean {
  let isAnyInside = false;
  for (const edge of edges) {
    const found = cut(edge, area);
    if (found === undefined) {
      return false;
    }
    for (const piece of found.pieces) {
      if (!isOn(piece, found.along)) {
        if (!isMiddleInside(piece, area)) {
          return false;
        }
        isAnyInside = true;
      }
    }
  }
  return isAnyInside;
}

/** Whether an area has a part of an edge inside of it. */
function hasEdgeInside(area: Prepared, edge: Edge): boolean {
  const found = cut(edge, area);
  return (
    found === undefined ||
    found.pieces.some((piece) => !isOn(piece, found.along) && isMiddleInside(piece, area))
  );
}

function isAreaInArea(edges: Edges, outer: Prepared): boolean {
  const inner = prepareEdges(edges);
  for (const edge of inner.edges) {
    const found = cut(edge, outer);
    if (found === undefined) {
      return false;
    }
    for (const piece of found.pieces) {
      const isOut = isOn(piece, found.along)
        ? // Both have the piece as an edge, so they have to be on the same side of it.
          isMiddleInside(piece, outer) !== isMiddleInside(piece, inner)
        : !isMiddleInside(piece, outer);
      if (isOut) {
        return false;
      }
    }
  }
  // Such as a hole of the outer one.
  return !outer.tree.some(inner.tree.box, (edge) => hasEdgeInside(inner, edge));
}

/** Whether an area or a line is within an area whose edges it does not touch. */
function isApartInside(inner: Edges, area: Prepared): boolean {
  // All of a ring or line is on the same side of the other one's edges.
  return (
    inner.starts.every((start) => isInside(start, area)) &&
    !(inner.isArea && area.starts.some((start) => isInsideEdges(start, inner)))
  );
}

/** Whether a geometry is within another one. */
export function isWithin(inner: Edges, outer: Prepared): boolean {
  if (inner.isPoint) {
    return pointsAreWithin(inner, outer);
  }
  if (!outer.isArea) {
    return !inner.isArea && !outer.isPoint && isAlongLines(inner, outer);
  }
  const isTouching = inner.edges.some((edge) =>
    outer.tree.some(boxOfEdge(edge), (other) => meet(edge, other)),
  );
  if (!isTouching) {
    return isApartInside(inner, outer);
  }
  return inner.isArea ? isAreaInArea(inner, outer) : isLineInArea(inner, outer);
}
