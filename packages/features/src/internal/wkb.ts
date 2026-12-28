/** Well-known binary, little-endian and with two dimensions: how the stores give geometries. */
import type { BoundingBox, FeatureGeometry } from "@map-worker/core/plugin";

type Type = FeatureGeometry["type"];

/** By type, its number, and the type of its parts when these are geometries too. */
const TYPES: Readonly<Record<Type, { readonly code: number; readonly part?: Type }>> = {
  Point: { code: 1 },
  LineString: { code: 2 },
  Polygon: { code: 3 },
  MultiPoint: { code: 4, part: "Point" },
  MultiLineString: { code: 5, part: "LineString" },
  MultiPolygon: { code: 6, part: "Polygon" },
};

/** The byte order and the code of the type. */
const HEADER = 5;
const COUNT = 4;
const POSITION = 16;

function isType(type: string): type is Type {
  return Object.hasOwn(TYPES, type);
}

function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) {
    throw new TypeError("has coordinates that are not lists of numbers");
  }
  return value;
}

function sizeOf(type: Type, coordinates: unknown): number {
  const { part } = TYPES[type];
  if (type === "Point") {
    return HEADER + POSITION;
  }
  const parts = list(coordinates);
  if (part !== undefined) {
    return parts.reduce<number>((sum, one) => sum + sizeOf(part, one), HEADER + COUNT);
  }
  return type === "LineString"
    ? HEADER + COUNT + parts.length * POSITION
    : parts.reduce<number>(
        (sum, ring) => sum + COUNT + list(ring).length * POSITION,
        HEADER + COUNT,
      );
}

class Writer {
  readonly bytes: Uint8Array;
  readonly box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  readonly #view: DataView;
  #at = 0;

  constructor(size: number) {
    this.bytes = new Uint8Array(size);
    this.#view = new DataView(this.bytes.buffer);
  }

  geometry(type: Type, coordinates: unknown): void {
    const { code, part } = TYPES[type];
    this.#view.setUint8(this.#at, 1);
    this.#view.setUint32(this.#at + 1, code, true);
    this.#at += HEADER;
    if (type === "Point") {
      this.#position(coordinates);
    } else if (type === "LineString") {
      this.#positions(coordinates);
    } else {
      const parts = this.#count(coordinates);
      for (const one of parts) {
        if (part === undefined) {
          this.#positions(one);
        } else {
          this.geometry(part, one);
        }
      }
    }
  }

  #count(value: unknown): readonly unknown[] {
    const all = list(value);
    this.#view.setUint32(this.#at, all.length, true);
    this.#at += COUNT;
    return all;
  }

  #positions(value: unknown): void {
    for (const one of this.#count(value)) {
      this.#position(one);
    }
  }

  #position(value: unknown): void {
    const [x, y] = list(value);
    if (!isNumber(x) || !isNumber(y)) {
      throw new TypeError("has a coordinate that is not a number");
    }
    this.#view.setFloat64(this.#at, x, true);
    this.#view.setFloat64(this.#at + 8, y, true);
    this.#at += POSITION;
    const { box } = this;
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** A geometry that was written, and the box around it when it has any positions. */
export interface Written {
  readonly wkb: Uint8Array;
  readonly box: BoundingBox | undefined;
}

/**
 * Writes a geometry of GeoJSON. Heights are left out.
 *
 * @throws TypeError when it is not one, with a message that goes on after the name of a feature.
 */
export function writeWkb(geometry: { readonly type: string }): Written {
  const { type } = geometry;
  if (!isType(type)) {
    throw new TypeError(`has a geometry of the type "${type}", which cannot be used`);
  }
  const coordinates = "coordinates" in geometry ? geometry.coordinates : undefined;
  const writer = new Writer(sizeOf(type, coordinates));
  writer.geometry(type, coordinates);
  const { bytes: wkb, box } = writer;
  return { wkb, box: box[0] === Infinity ? undefined : box };
}

/** What takes the parts of a geometry, in their order. */
export interface GeometrySink {
  readonly point: (x: number, y: number) => void;
  /** Begins a line, or a ring of a polygon. */
  readonly begin: (x: number, y: number) => void;
  readonly lineTo: (x: number, y: number) => void;
  /** Ends a ring of a polygon. */
  readonly close: () => void;
}

/** Whether a geometry has an inside. */
export function isArea(wkb: Uint8Array): boolean {
  const code = wkb[1];
  return code === TYPES.Polygon.code || code === TYPES.MultiPolygon.code;
}

/** Whether a geometry is one or more points. */
export function isPoint(wkb: Uint8Array): boolean {
  const code = wkb[1];
  return code === TYPES.Point.code || code === TYPES.MultiPoint.code;
}

/** Goes through a geometry of a store, without making objects for it. */
export function walkWkb(wkb: Uint8Array, sink: GeometrySink): void {
  const view = new DataView(wkb.buffer, wkb.byteOffset, wkb.byteLength);
  let at = 0;
  const count = (): number => {
    at += COUNT;
    return view.getUint32(at - COUNT, true);
  };
  const line = (): void => {
    const length = count();
    for (let index = 0; index < length; index += 1) {
      const [x, y] = [view.getFloat64(at, true), view.getFloat64(at + 8, true)];
      at += POSITION;
      if (index === 0) {
        sink.begin(x, y);
      } else {
        sink.lineTo(x, y);
      }
    }
  };
  const geometry = (): void => {
    const code = view.getUint32(at + 1, true);
    at += HEADER;
    if (code === TYPES.Point.code) {
      sink.point(view.getFloat64(at, true), view.getFloat64(at + 8, true));
      at += POSITION;
    } else if (code === TYPES.LineString.code) {
      line();
    } else {
      const length = count();
      for (let index = 0; index < length; index += 1) {
        if (code === TYPES.Polygon.code) {
          line();
          sink.close();
        } else {
          geometry();
        }
      }
    }
  };
  geometry();
}

/** Reads a geometry as GeoJSON. */
export function readWkb(wkb: Uint8Array): FeatureGeometry {
  const view = new DataView(wkb.buffer, wkb.byteOffset, wkb.byteLength);
  let at = 0;
  const position = (): readonly number[] => {
    at += POSITION;
    return [view.getFloat64(at - POSITION, true), view.getFloat64(at - POSITION + 8, true)];
  };
  const several = <T>(read: () => T): readonly T[] => {
    const length = view.getUint32(at, true);
    at += COUNT;
    return Array.from({ length }, read);
  };
  const line = (): readonly (readonly number[])[] => several(position);
  const rings = (): readonly (readonly (readonly number[])[])[] => several(line);
  /** A part of a geometry has a header of its own. */
  const part =
    <T>(read: () => T) =>
    (): T => {
      at += HEADER;
      return read();
    };
  const code = view.getUint32(1, true);
  at = HEADER;
  switch (code) {
    case TYPES.Point.code:
      return { type: "Point", coordinates: position() };
    case TYPES.LineString.code:
      return { type: "LineString", coordinates: line() };
    case TYPES.Polygon.code:
      return { type: "Polygon", coordinates: rings() };
    case TYPES.MultiPoint.code:
      return { type: "MultiPoint", coordinates: several(part(position)) };
    case TYPES.MultiLineString.code:
      return { type: "MultiLineString", coordinates: several(part(line)) };
    case TYPES.MultiPolygon.code:
      return { type: "MultiPolygon", coordinates: several(part(rings)) };
    default:
      throw new TypeError(`There is no geometry with the number ${code}`);
  }
}
