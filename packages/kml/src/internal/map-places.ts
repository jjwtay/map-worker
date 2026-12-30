/** Where the pixels of an image are on the earth, for maps where that is another way for each. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { type DrawingView, pixelsOf, projectionOf } from "@map-worker/toolkit/drawing";

/** A part of an image, in whole pixels. */
export interface PixelArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Longitude and latitude. Both are `NaN` where the map has no earth. */
export type Place = readonly [longitude: number, latitude: number];
type Vector = readonly [x: number, y: number, z: number];
/** The upper left corner, the upper right one, and those below them. */
type Corners = readonly [Vector, Vector, Vector, Vector];
type Visit = (column: number, row: number, longitude: number, latitude: number) => void;

/** From which pixel to which, without the last ones. */
interface Cell {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** Only the corners of cells with so many pixels are asked for, since that takes long. */
const CELL = 8;
/** How far a pixel can be from where it belongs. */
const TOLERANCE = 0.25;
const NOWHERE: Place = [Number.NaN, Number.NaN];
const NO_VECTOR: Vector = [Number.NaN, Number.NaN, Number.NaN];
const RADIANS = Math.PI / 180;

/** As a position on a ball, which has no edge at 180 degrees and no poles. */
function vectorOf([longitude, latitude]: Place): Vector {
  const beside = Math.cos(latitude * RADIANS);
  return [
    beside * Math.cos(longitude * RADIANS),
    beside * Math.sin(longitude * RADIANS),
    Math.sin(latitude * RADIANS),
  ];
}

const placeOf = (x: number, y: number, z: number): Place => [
  Math.atan2(y, x) / RADIANS,
  Math.atan2(z, Math.sqrt(x * x + y * y)) / RADIANS,
];

const middleOf = ([a, b, c, d]: Corners): Vector => [
  (a[0] + b[0] + c[0] + d[0]) / 4,
  (a[1] + b[1] + c[1] + d[1]) / 4,
  (a[2] + b[2] + c[2] + d[2]) / 4,
];

/** Whether a cell can have something of a box of degrees. */
function canBeIn([west, south, east, north]: BoundingBox, corners: Corners): boolean {
  const middle = middleOf(corners);
  const [longitude, latitude] = placeOf(...middle);
  const farthest = Math.max(
    ...corners.map(([x, y, z]) => Math.hypot(x - middle[0], y - middle[1], z - middle[2])),
  );
  // In degrees, and a bit more, since the straight way through the ball is shorter.
  const reach = (1.2 * farthest) / RADIANS;
  if (latitude + reach < south || latitude - reach > north) {
    return false;
  }
  const highest = Math.abs(latitude) + reach;
  const beside = highest < 90 ? reach / Math.cos(highest * RADIANS) : 360;
  const turns = (longitude - west + beside) / 360;
  return (turns - Math.floor(turns)) * 360 <= east - west + 2 * beside;
}

/** Goes through the pixels of a cell, whose places are between those of its corners. */
function visitBetween(
  { left, top, right, bottom }: Cell,
  [a, b, c, d]: Corners,
  visit: Visit,
): void {
  for (let row = top; row < bottom; row += 1) {
    const v = (row - top + 0.5) / CELL;
    const x = a[0] + (c[0] - a[0]) * v;
    const y = a[1] + (c[1] - a[1]) * v;
    const z = a[2] + (c[2] - a[2]) * v;
    const toX = b[0] + (d[0] - b[0]) * v - x;
    const toY = b[1] + (d[1] - b[1]) * v - y;
    const toZ = b[2] + (d[2] - b[2]) * v - z;
    for (let column = left; column < right; column += 1) {
      const u = (column - left + 0.5) / CELL;
      const [longitude, latitude] = placeOf(x + toX * u, y + toY * u, z + toZ * u);
      visit(column, row, longitude, latitude);
    }
  }
}

/** The places of all pixels in a part of an image. */
export class MapPlaces {
  readonly #area: PixelArea;
  readonly #placeAt: (x: number, y: number) => Place;
  readonly #pixelAt: (longitude: number, latitude: number) => readonly [x: number, y: number];
  readonly #columns: number;
  /** Of each corner of a cell, row by row. */
  readonly #places: readonly Place[];
  readonly #vectors: readonly Vector[];

  constructor(view: DrawingView, area: PixelArea) {
    const { bbox, width, height } = view;
    const [west, south, east, north]: BoundingBox = bbox;
    const { unproject } = projectionOf(view);
    const toPixel = pixelsOf(view);
    this.#area = area;
    this.#pixelAt = toPixel;
    this.#placeAt = (x, y) => {
      const place = unproject(
        west + (x * (east - west)) / width,
        north - (y * (north - south)) / height,
      );
      // Some projections give a place for what is beside the earth, which they put elsewhere.
      const [backX, backY] = place === undefined ? NOWHERE : toPixel(...place);
      return place !== undefined && Math.abs(backX - x) < 1 && Math.abs(backY - y) < 1
        ? place
        : NOWHERE;
    };
    this.#columns = Math.ceil(area.width / CELL) + 1;
    const rows = Math.ceil(area.height / CELL) + 1;
    this.#places = Array.from({ length: this.#columns * rows }, (_, index) =>
      this.#placeAt(
        area.x + (index % this.#columns) * CELL,
        area.y + Math.floor(index / this.#columns) * CELL,
      ),
    );
    this.#vectors = this.#places.map(vectorOf);
  }

  /** The places of some pixels all over the area, as far as there is earth. */
  get some(): readonly Place[] {
    return this.#places.filter(([longitude]) => !Number.isNaN(longitude));
  }

  /** Whether a pole is in the area, or so near to it that all longitudes can be. */
  get hasPole(): boolean {
    const { x, y, width, height } = this.#area;
    return [-90, 90].some((latitude) => {
      const [poleX, poleY] = this.#pixelAt(0, latitude);
      return (
        poleX > x - CELL &&
        poleX < x + width + CELL &&
        poleY > y - CELL &&
        poleY < y + height + CELL
      );
    });
  }

  /**
   * Goes through the pixels of the area that are on the earth.
   *
   * @param box - What is wanted, in degrees. Most of what is outside of it is left out.
   */
  each(box: BoundingBox, visit: Visit): void {
    const { width, height } = this.#area;
    for (let top = 0; top < height; top += CELL) {
      for (let left = 0; left < width; left += CELL) {
        const index = (top / CELL) * this.#columns + left / CELL;
        const corners = [index, index + 1, index + this.#columns, index + this.#columns + 1];
        const [a, b, c, d] = corners.map((corner) => this.#vectors[corner] ?? NO_VECTOR);
        if (a === undefined || b === undefined || c === undefined || d === undefined) {
          continue;
        }
        const isEarth = [a, b, c, d].map(([x]) => !Number.isNaN(x));
        const isAtEdge = isEarth.includes(false);
        // Where corners are far from each other, such as at the edge of a map, nothing is left out.
        if (!isEarth.includes(true) || (!isAtEdge && !canBeIn(box, [a, b, c, d]))) {
          continue;
        }
        const [right, bottom] = [Math.min(left + CELL, width), Math.min(top + CELL, height)];
        const cell = { left, top, right, bottom };
        if (!isAtEdge && this.#isEven(cell, [a, b, c, d])) {
          visitBetween(cell, [a, b, c, d], visit);
        } else {
          this.#visitEach(cell, visit);
        }
      }
    }
  }

  /** Whether the places in a cell are near enough to what is between those of its corners. */
  #isEven({ left, top }: Cell, corners: Corners): boolean {
    const { x, y } = this.#area;
    const [middleX, middleY] = this.#pixelAt(...placeOf(...middleOf(corners)));
    const [offX, offY] = [middleX - x - left - CELL / 2, middleY - y - top - CELL / 2];
    return Math.hypot(offX, offY) <= TOLERANCE;
  }

  /** Asks for each place in a cell by itself, as at the edge of the earth. */
  #visitEach({ left, top, right, bottom }: Cell, visit: Visit): void {
    const { x, y } = this.#area;
    for (let row = top; row < bottom; row += 1) {
      for (let column = left; column < right; column += 1) {
        const [longitude, latitude] = this.#placeAt(x + column + 0.5, y + row + 0.5);
        if (!Number.isNaN(longitude)) {
          visit(column, row, longitude, latitude);
        }
      }
    }
  }
}
