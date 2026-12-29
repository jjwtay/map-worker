/** Chooses the positions of a shape that can be seen in an image. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { overlaps } from "./box-index.js";
import { boxAround, PIECE, piecesOf, type PreparedShape } from "./prepare-shape.js";
import { type Projection, projectionOf, toDegrees } from "./projection.js";
import { type DrawingView, resolutionOf } from "./renderer.js";
import { Lines } from "./wkb-writer.js";

/**
 * The pixels of an image that have a dot already, for {@link visibleWkb}. More of the same on one of them
 * would not be seen. Each image needs new ones.
 */
export class SeenDots {
  /** By the pixel, the rule of the topmost dot. */
  readonly #rules = new Map<number, number>();

  /** Whether the topmost dot of the pixel had another rule, or there was none. It has one then. */
  take(column: number, row: number, rule: number): boolean {
    // Images are far smaller than this, and what is outside of them is not asked for.
    const key = column * 2 ** 24 + row;
    const isFree = this.#rules.get(key) !== rule;
    this.#rules.set(key, rule);
    return isFree;
  }
}

/** The dots of an image, and the rule of a shape, for {@link visibleWkb}. */
export interface RuledDots {
  /** Those of the whole image. */
  readonly dots: SeenDots;
  /** Which of the looks the shape has. A dot is drawn on one of another rule. */
  readonly rule: number;
}

/** A part of an image, and how small something in it can be to be seen, for {@link visibleWkb}. */
export class SeenArea {
  /** In degrees, with the margin. */
  readonly box: BoundingBox;
  /** Half a pixel, in degrees of longitude. */
  readonly #across: number;
  /** Half a pixel in degrees of latitude, by the whole degrees away from the equator. */
  readonly #along: readonly number[];
  readonly #projection: Projection;
  readonly #view: DrawingView;

  /**
   * @param view - The image.
   * @param bbox - The part of it, in the units of the map.
   * @param margin - How far something can be outside and still be seen, in pixels of the page.
   */
  constructor(view: DrawingView, bbox: BoundingBox, margin: number) {
    const [west, south, east, north] = view.bbox;
    const projection = projectionOf(view.crs);
    this.#view = view;
    this.#projection = projection;
    this.box = toDegrees(projection, bbox, margin * resolutionOf(view));
    const { x, y } = projection;
    this.#across = (east - west) / view.width / 2 / (x(1) - x(0));
    const half = (north - south) / view.height / 2;
    this.#along = Array.from({ length: 91 }, (_, degrees) =>
      // The pole itself is infinitely far away in web mercator.
      degrees > 89 ? 0 : half / ((y(degrees + 0.01) - y(degrees - 0.01)) / 0.02),
    );
  }

  /** Half a pixel in degrees of longitude and latitude, where a box is. */
  half([, south, , north]: BoundingBox): readonly [number, number] {
    const furthest = Math.min(90, Math.ceil(Math.max(Math.abs(south), Math.abs(north))));
    return [this.#across, this.#along[furthest] ?? 0];
  }

  /** Whether something with this box is not larger than half a pixel. */
  isTiny(box: BoundingBox): boolean {
    const [across, along] = this.half(box);
    return box[2] - box[0] <= across && box[3] - box[1] <= along;
  }

  /** The pixel of the image that a position is in. */
  pixel(longitude: number, latitude: number): readonly [number, number] {
    const { bbox, width, height } = this.#view;
    const [west, south, east, north] = bbox;
    return [
      Math.floor(((this.#projection.x(longitude) - west) / (east - west)) * width),
      Math.floor(((north - this.#projection.y(latitude)) / (north - south)) * height),
    ];
  }
}

/** Something so small that only its box is drawn, unless there is a dot already. */
function addDot(
  lines: Lines,
  kind: PreparedShape["kind"],
  [west, south, east, north]: BoundingBox,
  area: SeenArea,
  ruled: RuledDots | undefined,
): void {
  if (ruled !== undefined && !ruled.dots.take(...area.pixel(west, north), ruled.rule)) {
    return;
  }
  lines.begin();
  lines.add(west, south);
  if (kind === "area") {
    lines.add(east, south);
    lines.add(east, north);
    lines.add(west, north);
    lines.add(west, south);
  } else {
    lines.add(east, north);
  }
}

/**
 * Adds a line or a ring. A piece that is outside, or tiny, becomes a straight line. That stays in the
 * box of the piece, so what is inside of a ring stays inside.
 *
 * @param from - Its first position, and `to` is the one after its last.
 * @param firstPiece - The place of its first piece in the list of the shape.
 */
function addLine(
  lines: Lines,
  { positions, pieces }: PreparedShape,
  { from, to, firstPiece }: { from: number; to: number; firstPiece: number },
  area: SeenArea,
): void {
  let [lastX, lastY] = [Infinity, Infinity];
  lines.begin();
  const count = piecesOf(to - from);
  for (let piece = 0; piece < count; piece += 1) {
    const box = boxAround(pieces, firstPiece + piece, firstPiece + piece + 1);
    const [across, along] = area.half(box);
    const start = from + piece * PIECE;
    const isSeen = overlaps(box, area.box) && !area.isTiny(box);
    const end = isSeen ? Math.min(start + PIECE, to) : start + 1;
    for (let at = 2 * start; at < 2 * end; at += 2) {
      const [x, y] = [positions[at] ?? 0, positions[at + 1] ?? 0];
      if (Math.abs(x - lastX) > across || Math.abs(y - lastY) > along) {
        lines.add(x, y);
        [lastX, lastY] = [x, y];
      }
    }
  }
  const [x, y] = [positions[2 * to - 2] ?? 0, positions[2 * to - 1] ?? 0];
  if (x !== lastX || y !== lastY) {
    lines.add(x, y);
  }
}

function addPoints(lines: Lines, { positions }: PreparedShape, { box }: SeenArea): void {
  for (let at = 0; at < positions.length; at += 2) {
    const [x, y] = [positions[at] ?? 0, positions[at + 1] ?? 0];
    if (overlaps([x, y, x, y], box)) {
      lines.begin();
      lines.add(x, y);
    }
  }
}

/**
 * Gives what can be seen of a shape as WKB for {@link drawShapes}. It looks the same as all of it, and
 * is drawn far sooner when the shape has many positions, or is mostly outside of the image.
 *
 * @param shape - The shape, from {@link prepareShape}.
 * @param area - The image, or the part around a click.
 * @param ruled - The dots of the image, to draw only one of all tiny shapes on a pixel. Without it, each
 * is there, as a click needs it.
 * @returns The WKB, or `undefined` when nothing of it can be seen.
 *
 * @example
 * ```ts
 * const area = new SeenArea(request, request.bbox, reachOf(LOOK));
 * const dots = new SeenDots();
 * const shapes = tracks.flatMap(({ id, shape }) => {
 *   const wkb = visibleWkb(shape, area, { dots, rule: 0 });
 *   return wkb === undefined ? [] : [{ id, wkb, rule: 0 }];
 * });
 * return drawShapes(shapes, [LOOK], request, signal);
 * ```
 */
export function visibleWkb(
  shape: PreparedShape,
  area: SeenArea,
  ruled?: RuledDots,
): Uint8Array | undefined {
  const { kind, box, parts, positions, pieces } = shape;
  if (!overlaps(box, area.box)) {
    return undefined;
  }
  const lines = new Lines();
  if (kind === "point") {
    addPoints(lines, shape, area);
  } else if (area.isTiny(box)) {
    addDot(lines, kind, box, area, ruled);
  } else {
    let firstPiece = 0;
    for (const [index, from] of parts.entries()) {
      const to = parts[index + 1] ?? positions.length / 2;
      const nextPiece = firstPiece + piecesOf(to - from);
      const partBox = parts.length === 1 ? box : boxAround(pieces, firstPiece, nextPiece);
      if (overlaps(partBox, area.box)) {
        if (area.isTiny(partBox)) {
          addDot(lines, kind, partBox, area, ruled);
        } else {
          addLine(lines, shape, { from, to, firstPiece }, area);
        }
      }
      firstPiece = nextPiece;
    }
  }
  return lines.toWkb(kind);
}
