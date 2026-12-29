/** A track or a route that is being read. Its points come in pieces. */
import type { FeatureGeometry } from "@map-worker/core/plugin";
import { type PreparedShape, prepareShape } from "@map-worker/features/drawing";
import type { StatsPoint } from "@gpx-ts/stats";

import type { Route, Track } from "./fields.js";

type Position = readonly [longitude: number, latitude: number];

/** What is kept of a point. Its extensions would need far more memory. */
function pointOf({ lat, lon, ele, time }: StatsPoint): StatsPoint {
  return { lat, lon, ele, time };
}

const hasPosition = ({ lat, lon }: StatsPoint): boolean =>
  Number.isFinite(lat) && Number.isFinite(lon);

/** The parts that can be seen: with one position there is no line. */
function linesOf(segments: readonly (readonly StatsPoint[])[]): readonly (readonly Position[])[] {
  return segments
    .map((points) => points.filter(hasPosition).map(({ lat, lon }): Position => [lon, lat]))
    .filter(({ length }) => length > 1);
}

function shapeOf(lines: readonly (readonly Position[])[]): PreparedShape | undefined {
  const positions = new Float64Array(2 * lines.reduce((sum, { length }) => sum + length, 0));
  const parts = new Uint32Array(lines.length);
  let at = 0;
  for (const [index, line] of lines.entries()) {
    parts[index] = at / 2;
    for (const [x, y] of line) {
      positions[at] = x;
      positions[at + 1] = y;
      at += 2;
    }
  }
  return prepareShape("line", { positions, parts }, { canCrossSeam: true });
}

/** The line of a track or a route, for WFS and for the drawing. */
export interface LinePlace {
  readonly geometry: FeatureGeometry | null;
  readonly shape: PreparedShape | undefined;
}

export class Line {
  readonly kind: "track" | "route";
  /** All that was read of it so far, but only the last points. */
  #head: Track | Route;
  readonly #segments: StatsPoint[][] = [];

  constructor(kind: "track" | "route", head: Track | Route) {
    this.kind = kind;
    this.#head = head;
  }

  get head(): Track | Route {
    return this.#head;
  }

  /**
   * Adds what one piece has of it.
   *
   * @param isSameSegment - Whether its first segment goes on from the piece before.
   */
  add(part: Track | Route, isSameSegment: boolean): void {
    this.#head = part;
    const segments =
      "rtept" in part
        ? [part.rtept ?? []]
        : "trkseg" in part
          ? (part.trkseg ?? []).map(({ trkpt = [] }) => trkpt)
          : [];
    for (const [index, points] of segments.entries()) {
      const last = this.#segments.at(-1);
      if (index === 0 && isSameSegment && last !== undefined) {
        // Not with `push(...points)`, which fails with too many.
        for (const point of points) {
          last.push(pointOf(point));
        }
      } else {
        this.#segments.push(points.map(pointOf));
      }
    }
  }

  /** Its points, for the statistics. */
  get track(): { readonly trkseg: readonly { readonly trkpt: readonly StatsPoint[] }[] } {
    return { trkseg: this.#segments.map((trkpt) => ({ trkpt })) };
  }

  /** Where it is. A track can have several lines, and a route has one. */
  get place(): LinePlace {
    const lines = linesOf(this.#segments);
    const [first] = lines;
    const geometry: FeatureGeometry | null =
      first === undefined
        ? null
        : this.kind === "route"
          ? { type: "LineString", coordinates: first }
          : { type: "MultiLineString", coordinates: lines };
    return { geometry, shape: first === undefined ? undefined : shapeOf(lines) };
  }
}
