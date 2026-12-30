/** Chooses the positions of a shape that can be seen in an image. */
import type { BoundingBox } from "@map-worker/core/plugin";

import { overlaps, union } from "./boxes.js";
import { pixelsOf } from "./canvas.js";
import { type HalfPixel, halfPixel } from "./pixel-sizes.js";
import { boxAround, PIECE, piecesOf, type PreparedShape } from "./prepare-shape.js";
import { projectionOf, toDegrees } from "./projection.js";
import { type DrawingView, resolutionOf, type World } from "./view.js";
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
  /** Half a pixel in degrees of longitude and latitude, where a box is. */
  readonly half: HalfPixel;
  readonly #toPixel: ReturnType<typeof pixelsOf>;
  /** Whether a straight line in degrees is one on the map. */
  readonly #isStraight: boolean;
  /** The image with the margin, in its pixels. */
  readonly #frame: BoundingBox;
  /** The copy of the world that it is in, when the image shows several. */
  readonly world: World | undefined;

  /**
   * @param view - The image.
   * @param bbox - The part of it, in the units of the map.
   * @param margin - How far something can be outside and still be seen, in pixels of the page.
   */
  constructor(view: DrawingView, bbox: BoundingBox, margin: number) {
    const projection = projectionOf(view);
    this.box = toDegrees(projection, bbox, margin * resolutionOf(view));
    this.half = halfPixel(view, this.box);
    this.#toPixel = pixelsOf(view);
    this.#isStraight = projection.isCylindrical;
    this.world = view.world;
    const more = margin * view.pixelRatio;
    this.#frame = [-more, -more, view.width + more, view.height + more];
  }

  /** Whether something with this box is not larger than half a pixel. */
  isTiny(box: BoundingBox): boolean {
    const [across, along] = this.half(box);
    return box[2] - box[0] <= across && box[3] - box[1] <= along;
  }

  /**
   * Whether a piece of a line, or a straight one between its ends, cannot be seen, and nothing between
   * the two either.
   *
   * @param box - The box around the piece.
   * @param positions - Those of the shape, of which the piece has the ones from `from` to before `to`.
   */
  isBeside(box: BoundingBox, positions: Float64Array, from: number, to: number): boolean {
    if (overlaps(box, this.box)) {
      return false;
    }
    if (this.#isStraight) {
      return true;
    }
    // A line around a pole is in a flat box of degrees, and its ends can be on both sides of the image.
    let around: BoundingBox | undefined;
    for (let at = 2 * from; at < 2 * to; at += 2) {
      const [x, y] = this.#toPixel(positions[at] ?? 0, positions[at + 1] ?? 0);
      around = union([x, y, x, y], around);
    }
    return around === undefined || !overlaps(around, this.#frame);
  }

  /** The pixel of the image that a position is in. */
  pixel(longitude: number, latitude: number): readonly [number, number] {
    const [x, y] = this.#toPixel(longitude, latitude);
    return [Math.floor(x), Math.floor(y)];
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
    const next = Math.min(start + PIECE, to);
    // The line goes on to the first position of the next piece.
    const isStraight =
      area.isTiny(box) || area.isBeside(box, positions, start, Math.min(next + 1, to));
    const end = isStraight ? start + 1 : next;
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

/** Adds what can be seen of the parts of a line or an area. */
function addParts(
  lines: Lines,
  shape: PreparedShape,
  area: SeenArea,
  ruled: RuledDots | undefined,
): void {
  const { kind, box, parts, positions, pieces } = shape;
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

/** The parts of a shape that crosses 180 degrees, in all places that an image shows, each once. */
function inAllWorlds(
  { kind, positions, parts, pieces }: PreparedShape,
  area: SeenArea,
): Iterable<PreparedShape> {
  const [west, , east] = area.box;
  const found = new Map<string, PreparedShape>();
  let firstPiece = 0;
  for (const [index, from] of parts.entries()) {
    const to = parts[index + 1] ?? positions.length / 2;
    const nextPiece = firstPiece + piecesOf(to - from);
    const box = boxAround(pieces, firstPiece, nextPiece);
    const last = Math.floor((east - box[0]) / 360);
    for (let turn = Math.ceil((west - box[2]) / 360); turn <= last; turn += 1) {
      const by = 360 * turn;
      // The copies on both sides are the same part, and can differ in the last digits.
      const key = `${to - from} ${box[1]} ${box[3]} ${(box[0] + by).toFixed(6)}`;
      if (!found.has(key)) {
        const moved = (values: Float64Array): Float64Array =>
          values.map((value, at) => (at % 2 === 0 ? value + by : value));
        found.set(key, {
          kind,
          box: [box[0] + by, box[1], box[2] + by, box[3]],
          positions: moved(positions.subarray(2 * from, 2 * to)),
          parts: Uint32Array.of(0),
          pieces: moved(pieces.subarray(4 * firstPiece, 4 * nextPiece)),
        });
      }
    }
    firstPiece = nextPiece;
  }
  return found.values();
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
  const { kind, box, positions, hasCopies = false } = shape;
  if (!overlaps(box, area.box)) {
    return undefined;
  }
  const lines = new Lines();
  if (kind === "point") {
    addPoints(lines, shape, area);
  } else if (hasCopies && area.world !== undefined) {
    // A hole has to be in the same image as the area around it, so one world draws all of the shape.
    if (!area.world.isFirst(`${kind} ${positions.length} ${box.join(" ")}`)) {
      return undefined;
    }
    for (const part of inAllWorlds(shape, area)) {
      addParts(lines, part, area, ruled);
    }
  } else if (area.isTiny(box)) {
    addDot(lines, kind, box, area, ruled);
  } else {
    addParts(lines, shape, area, ruled);
  }
  return lines.toWkb(kind);
}
