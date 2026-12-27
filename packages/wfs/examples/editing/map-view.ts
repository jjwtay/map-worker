/** Which part of the world is on the screen, in web mercator. */

/** Meters for one degree of longitude. */
const DEGREE = 20037508.342789244 / 180;

export type Position = readonly [x: number, y: number];

const toMercator = ([longitude, latitude]: Position): Position => [
  longitude * DEGREE,
  (Math.log(Math.tan(((90 + latitude) * Math.PI) / 360)) * 180 * DEGREE) / Math.PI,
];

const toDegrees = ([x, y]: Position): Position => [
  x / DEGREE,
  (Math.atan(Math.exp((y / DEGREE / 180) * Math.PI)) * 360) / Math.PI - 90,
];

export class MapView {
  readonly #element: HTMLElement;
  #center: Position;
  /** Meters of the map in a pixel. */
  #resolution: number;

  constructor(element: HTMLElement, center: Position, degreesWide: number) {
    this.#element = element;
    this.#center = toMercator(center);
    this.#resolution = (degreesWide * DEGREE) / element.clientWidth;
  }

  get size(): { readonly width: number; readonly height: number } {
    return { width: this.#element.clientWidth, height: this.#element.clientHeight };
  }

  /** The part that is shown, for a request to WMS. */
  get bbox(): readonly [number, number, number, number] {
    const { width, height } = this.size;
    const [x, y] = this.#center;
    const [w, h] = [(width / 2) * this.#resolution, (height / 2) * this.#resolution];
    return [x - w, y - h, x + w, y + h];
  }

  /** The pixel of a place in degrees. */
  toPixel(place: Position): Position {
    const [west, , , north] = this.bbox;
    const [x, y] = toMercator(place);
    return [(x - west) / this.#resolution, (north - y) / this.#resolution];
  }

  /** The place of a pixel, in degrees. */
  toPlace([x, y]: Position): Position {
    const [west, , , north] = this.bbox;
    return toDegrees([west + x * this.#resolution, north - y * this.#resolution]);
  }

  move([x, y]: Position): void {
    const [cx, cy] = this.#center;
    this.#center = [cx - x * this.#resolution, cy + y * this.#resolution];
  }

  /** Zooms, and keeps the place at a pixel where it is. */
  zoom(factor: number, at: Position): void {
    const before = this.toPlace(at);
    this.#resolution *= factor;
    const [x, y] = this.toPixel(before);
    this.move([at[0] - x, at[1] - y]);
  }
}
