/** Chooses the positions of a shape that can be seen in an image. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { Shape } from "../store-types.js";
import { overlaps } from "./boxes.js";
import { pixelsOf } from "./canvas.js";
import { type HalfPixel, halfPixel } from "./pixel-sizes.js";
import { reachesCut } from "./outline.js";
import { boxAround, PIECE, piecesOf, type PreparedShape } from "./prepare-shape.js";
import { projectionOf, toDegrees } from "./projection.js";
import { type DrawingView, resolutionOf, type World } from "./view.js";
import { Lines, NO_LINES } from "./wkb-writer.js";

/**
 * The pixels of an image that have a dot already, for {@link visibleShape}. More of the same on one of them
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

/** The dots of an image, and the rule of a shape, for {@link visibleShape}. */
export interface RuledDots {
  /** Those of the whole image. */
  readonly dots: SeenDots;
  /** Which of the looks the shape has. A dot is drawn on one of another rule. */
  readonly rule: number;
}

/** A part of an image, and how small something in it can be to be seen, for {@link visibleShape}. */
export class SeenArea {
  /** In degrees, with the margin. */
  readonly box: BoundingBox;
  /** Half a pixel in degrees of longitude and latitude, where a box is. */
  readonly half: HalfPixel;
  readonly #toPixel: ReturnType<typeof pixelsOf>;
  /** The same, on a map that shows each place once, for longitudes that go on past 180. */
  readonly #seen: BoundingBox;
  /** Whether the map shows the world again and again. */
  readonly isRepeated: boolean;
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
    this.world = view.world;
    this.isRepeated = projection.isRepeated;
    const [west, south, east, north] = this.box;
    const isAround = !this.isRepeated && east - west >= 360;
    this.#seen = isAround ? [-Infinity, south, Infinity, north] : this.box;
  }

  /** Whether something with this box is not larger than half a pixel. */
  isTiny(box: BoundingBox): boolean {
    const [across, along] = this.half(box);
    return box[2] - box[0] <= across && box[3] - box[1] <= along;
  }

  /** Whether something in a box of degrees can be seen. Lines are straight in degrees, so they stay in it. */
  sees(box: BoundingBox): boolean {
    return overlaps(box, this.#seen);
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
    const isStraight = area.isTiny(box) || !area.sees(box);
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

/** What the same part has again in its copies, which can differ in the last digits. */
const partKey = (length: number, [, south, , north]: BoundingBox, west: number): string =>
  `${length} ${south} ${north} ${west.toFixed(6)}`;

/** Adds what can be seen of the parts of a line or an area. */
function addParts(
  lines: Lines,
  shape: PreparedShape,
  area: SeenArea,
  ruled: RuledDots | undefined,
): void {
  const { kind, box, parts, positions, pieces, hasCopies = false } = shape;
  // A map that shows each place once has both copies of a shape over 180 degrees at the same one.
  const once = hasCopies && !area.isRepeated ? new Set<string>() : undefined;
  let firstPiece = 0;
  for (const [index, from] of parts.entries()) {
    const to = parts[index + 1] ?? positions.length / 2;
    const nextPiece = firstPiece + piecesOf(to - from);
    const partBox = parts.length === 1 ? box : boxAround(pieces, firstPiece, nextPiece);
    const key =
      once && partKey(to - from, partBox, partBox[0] - 360 * Math.floor(partBox[0] / 360));
    if (area.sees(partBox) && (key === undefined || once?.has(key) === false)) {
      once?.add(key ?? "");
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
      const key = partKey(to - from, box, box[0] + by);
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

/** What can be seen of a shape itself, or of its outline. */
function visibleWkb(
  shape: PreparedShape,
  area: SeenArea,
  ruled: RuledDots | undefined,
): Uint8Array | undefined {
  const { kind, box, positions, hasCopies = false } = shape;
  if (!area.sees(box)) {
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

/**
 * Gives what can be seen of a shape, for {@link drawShapes}. It looks the same as all of it, and is
 * drawn far sooner when the shape has many positions, or is mostly outside of the image.
 *
 * The lines between its positions are straight in degrees. To draw it in another way, use
 * {@link pixelsAlong}.
 *
 * @param shape - The shape, from {@link prepareShape}.
 * @param area - The image, or the part around a click.
 * @param ruled - The dots of the image, to draw only one of all tiny shapes on a pixel. Without it, each
 * is there, as a click needs it.
 * @returns The parts of a `Shape` with its geometry, or `undefined` when nothing of it can be seen.
 *
 * @example
 * ```ts
 * const area = new SeenArea(request, request.bbox, reachOf(LOOK));
 * const dots = new SeenDots();
 * const shapes = tracks.flatMap(({ id, shape }) => {
 *   const seen = visibleShape(shape, area, { dots, rule: 0 });
 *   return seen === undefined ? [] : [{ id, rule: 0, ...seen }];
 * });
 * return drawShapes(shapes, [LOOK], request, signal);
 * ```
 */
export function visibleShape(
  shape: PreparedShape,
  area: SeenArea,
  ruled?: RuledDots,
): Pick<Shape, "wkb" | "outline"> | undefined {
  const wkb = visibleWkb(shape, area, ruled);
  if (wkb === undefined || shape.outline === undefined || !reachesCut(area.box)) {
    return wkb && { wkb };
  }
  return { wkb, outline: visibleWkb(shape.outline, area, undefined) ?? NO_LINES };
}
