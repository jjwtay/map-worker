/** Follows lines over an image. They are straight in degrees, and so they are curves on some maps. */
import type { Position } from "../projection-types.js";
import { pixelsOf } from "./canvas.js";
import { projectionOf } from "./projection.js";
import type { DrawingView } from "./view.js";

/** How far a line can be from where it belongs, in pixels of the image. */
const TOLERANCE = 0.25;
/** In pixels of the image. A shorter line that also has less than 10 degrees is not that far off. */
const SHORT = 8;
const FEW_DEGREES = 10;
/** In degrees. It is a jump on the map when the ends of such a line are not near each other. */
const TINY = 1e-4;
/** In degrees. The middle of a longer line does not say how far it bends. */
const LONG = 90;
/** How far beside the image a line can still be seen, for its width, in pixels of the page. */
const ROOM = 100;

type Visit = (x: number, y: number) => void;

/** Goes along lines in degrees, and says where they are in an image. */
export interface Pen {
  /** Goes to the begin of a line, and gives its pixel. */
  readonly begin: (longitude: number, latitude: number) => Position;
  /** Goes on in a line. It visits the pixel of its new end, and before that others where it bends. */
  readonly lineTo: (longitude: number, latitude: number, visit: Visit) => void;
}

/** How far a place is from the nearest one of an edge. */
function distance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const share = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
  const near = Math.max(0, Math.min(1, share));
  return Math.hypot(x - ax - near * dx, y - ay - near * dy);
}

/** For maps on which a line in degrees can be a curve. */
function bending(view: DrawingView): Pen {
  const toPixel = pixelsOf(view);
  const { width, height, pixelRatio } = view;
  const room = ROOM * pixelRatio;
  let [longitude, latitude] = [0, 0];
  let pixel: Position = [0, 0];

  /** Whether an edge, and all that is up to `more` beside it, is outside of the image. */
  const isBeside = (
    [ax, ay]: Position,
    [mx, my]: Position,
    [bx, by]: Position,
    more: number,
  ): boolean =>
    Math.max(ax, mx, bx) + more < 0 ||
    Math.max(ay, my, by) + more < 0 ||
    Math.min(ax, mx, bx) - more > width ||
    Math.min(ay, my, by) - more > height;

  /** Visits what is between two places, without them. */
  const between = (
    fromX: number,
    fromY: number,
    from: Position,
    toX: number,
    toY: number,
    to: Position,
    visit: Visit,
  ): void => {
    const degrees = Math.abs(toX - fromX) + Math.abs(toY - fromY);
    const length = Math.abs(to[0] - from[0]) + Math.abs(to[1] - from[1]);
    // It is not finite where the map shows nothing.
    const isShort = length <= SHORT || !(length < Infinity) || degrees < TINY;
    if (degrees <= FEW_DEGREES && isShort) {
      return;
    }
    const [middleX, middleY] = [(fromX + toX) / 2, (fromY + toY) / 2];
    const middle = toPixel(middleX, middleY);
    if (degrees <= LONG) {
      const off = distance(...middle, ...from, ...to);
      if (off <= TOLERANCE) {
        // A line that bends both ways can go through the middle of its ends, and some have kinks.
        const isFlat = [0.25, 0.75].every((share) => {
          const [x, y] = [fromX + (toX - fromX) * share, fromY + (toY - fromY) * share];
          return distance(...toPixel(x, y), ...from, ...to) <= TOLERANCE;
        });
        if (isFlat) {
          return;
        }
      } else if (isBeside(from, middle, to, 2 * off + room)) {
        return;
      }
    }
    between(fromX, fromY, from, middleX, middleY, middle, visit);
    if (Number.isFinite(middle[0]) && Number.isFinite(middle[1])) {
      visit(...middle);
    }
    between(middleX, middleY, middle, toX, toY, to, visit);
  };

  return {
    begin: (x, y) => {
      [longitude, latitude] = [x, y];
      pixel = toPixel(x, y);
      return pixel;
    },
    lineTo: (x, y, visit) => {
      const next = toPixel(x, y);
      between(longitude, latitude, pixel, x, y, next, visit);
      visit(...next);
      [longitude, latitude] = [x, y];
      pixel = next;
    },
  };
}

/** Makes a pen for an image. Each needs its own when several lines are followed at the same time. */
export function penOf(view: DrawingView): Pen {
  if (!projectionOf(view).isCylindrical) {
    return bending(view);
  }
  const toPixel = pixelsOf(view);
  return { begin: toPixel, lineTo: (x, y, visit) => visit(...toPixel(x, y)) };
}

/**
 * Gives the function from a line in degrees to its pixels in an image. On maps where parallels are
 * curves, such as those of the poles, it has more positions where the line bends, as few as that needs.
 *
 * @example
 * ```ts
 * const along = pixelsAlong(view);
 * for (const [x, y] of along([[-30, 60], [30, 60]])) {
 *   path.lineTo(x, y);
 * }
 * ```
 */
export function pixelsAlong(
  view: DrawingView,
): (line: readonly (readonly number[])[]) => readonly Position[] {
  const pen = penOf(view);
  return (line) => {
    const pixels: Position[] = [];
    for (const [index, [longitude = 0, latitude = 0]] of line.entries()) {
      if (index === 0) {
        pixels.push(pen.begin(longitude, latitude));
      } else {
        pen.lineTo(longitude, latitude, (x, y) => pixels.push([x, y]));
      }
    }
    return pixels;
  };
}
