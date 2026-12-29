/** A track or a route that is being read. Its points come in pieces. */
import type { FeatureGeometry } from "@map-worker/core/plugin";
import { type PreparedShape, prepareShape } from "@map-worker/features/drawing";

import type { Route, Track } from "./fields.js";
import { type RecordedPoint, recordedPoint, type Recording, recordingOf } from "./recording.js";

type Segments = readonly (readonly RecordedPoint[])[];

const hasPosition = ({ lat, lon }: RecordedPoint): boolean =>
  Number.isFinite(lat) && Number.isFinite(lon);

/** The parts that can be seen: with one position there is no line. */
function linesOf(segments: readonly (readonly RecordedPoint[])[]): Segments {
  return segments.map((points) => points.filter(hasPosition)).filter(({ length }) => length > 1);
}

/** The line of a track or a route: for WFS, for the drawing and for the profile. */
export interface LinePlace {
  readonly geometry: FeatureGeometry | null;
  readonly shape?: PreparedShape | undefined;
  readonly recording?: Recording;
}

export class Line {
  readonly kind: "track" | "route";
  /** All that was read of it so far, but only the last points. */
  #head: Track | Route;
  readonly #segments: RecordedPoint[][] = [];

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
          last.push(recordedPoint(point));
        }
      } else {
        this.#segments.push(points.map(recordedPoint));
      }
    }
  }

  /** Its points, for the statistics. */
  get track(): { readonly trkseg: readonly { readonly trkpt: readonly RecordedPoint[] }[] } {
    return { trkseg: this.#segments.map((trkpt) => ({ trkpt })) };
  }

  /** Where it is. A track can have several lines, and a route has one. */
  get place(): LinePlace {
    const lines = linesOf(this.#segments);
    const coordinates = lines.map((line) => line.map(({ lat, lon }) => [lon, lat] as const));
    const [first] = coordinates;
    if (first === undefined) {
      return { geometry: null };
    }
    const recording = recordingOf(lines);
    return {
      geometry:
        this.kind === "route"
          ? { type: "LineString", coordinates: first }
          : { type: "MultiLineString", coordinates },
      shape: prepareShape("line", recording, { canCrossSeam: true }),
      recording,
    };
  }
}
