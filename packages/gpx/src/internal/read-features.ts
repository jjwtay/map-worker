/** Makes features of a GPX file, while it is read. */
import { readLine } from "@gpx-ts/extensions/topografix-style";
import { type GpxPiece, parseGpxStream, toGpx11 } from "@gpx-ts/parser";
import { pointStats, trackStats } from "@gpx-ts/stats";
import type { MapFeature } from "@map-worker/core/plugin";
import { type PreparedShape, prepareShape } from "@map-worker/features/drawing";
import { saxAdapter } from "@xmlez/adapter-sax";

import {
  type FeatureKind,
  lineProperties,
  type Properties,
  type Route,
  type Track,
  type Waypoint,
  waypointProperties,
} from "./fields.js";
import { Line } from "./line.js";
import type { Recording } from "./recording.js";

/** A track, route or waypoint. */
export interface GpxFeature {
  /** What WFS gives. */
  readonly feature: MapFeature;
  /** What is drawn. Without a position there is nothing. */
  readonly shape: PreparedShape | undefined;
  /** What was recorded along a track or a route. */
  readonly recording?: Recording;
  /** The color that the file gives it, as `#rrggbb`. */
  readonly color?: string;
}

export interface ReadOptions {
  /** The `id` of the file, with which those of its features begin. */
  readonly file: string;
  readonly minElevationChange: number;
  /** Is called for each part of the file that cannot be read. */
  readonly onProblem: () => void;
  /** As for `parseGpxStream`. */
  readonly pieceLength?: number;
}

const ONE_PART = Uint32Array.of(0);

/** The color of the line style of TopoGrafix. */
function colorOf({ extensions }: Track | Route): string | undefined {
  const { color } = readLine(extensions, { errors: "report", onReport: () => {} }) ?? {};
  return color !== undefined && /^[\da-f]{6}$/i.test(color) ? `#${color}` : undefined;
}

class Reader {
  readonly #options: ReadOptions;
  readonly #counts: Record<FeatureKind, number> = { track: 0, route: 0, waypoint: 0 };
  /** The last track or route, whose points can go on in the next piece. */
  #open: Line | undefined;

  constructor(options: ReadOptions) {
    this.#options = options;
  }

  /** The features that are complete now. */
  add({ continues, ...document }: GpxPiece): readonly GpxFeature[] {
    const { wpt = [], rte = [], trk = [] } = toGpx11(document).gpx;
    const found: GpxFeature[] = [];
    const lines = [
      ...rte.map((part) => ({ kind: "route", part }) as const),
      ...trk.map((part) => ({ kind: "track", part }) as const),
    ];
    // What goes on comes before all else in the piece.
    const goesOn = continues === "rte" ? "route" : continues === undefined ? undefined : "track";
    const next = goesOn && lines.findIndex(({ kind }) => kind === goesOn);
    if (next !== undefined && next !== -1) {
      const [line] = lines.splice(next, 1);
      if (line !== undefined) {
        this.#open?.add(line.part, continues !== "trk");
      }
    }
    if (wpt.length > 0 || lines.length > 0) {
      found.push(...this.end());
    }
    found.push(...wpt.map((waypoint) => this.#waypoint(waypoint)));
    for (const { kind, part } of lines) {
      found.push(...this.end());
      this.#open = new Line(kind, part);
      this.#open.add(part, false);
    }
    return found;
  }

  /** The last track or route, which is complete now. */
  end(): readonly GpxFeature[] {
    const line = this.#open;
    this.#open = undefined;
    if (line === undefined) {
      return [];
    }
    const { minElevationChange } = this.#options;
    const { geometry, shape, recording } = line.place;
    const color = colorOf(line.head);
    const properties = lineProperties(line.head, trackStats(line.track, { minElevationChange }));
    return [
      {
        feature: this.#feature(line.kind, geometry, properties),
        shape,
        ...(recording !== undefined && { recording }),
        ...(color !== undefined && { color }),
      },
    ];
  }

  #waypoint(waypoint: Waypoint): GpxFeature {
    const { lon, lat } = waypoint;
    const positions = Float64Array.of(lon, lat);
    const shape = prepareShape("point", { positions, parts: ONE_PART });
    const geometry =
      shape === undefined ? null : ({ type: "Point", coordinates: [lon, lat] } as const);
    // The place of the point does not matter for its time.
    const stats = pointStats([{ lat: 0, lon: 0, time: waypoint.time }]);
    return {
      feature: this.#feature("waypoint", geometry, waypointProperties(waypoint, stats)),
      shape,
    };
  }

  #feature(
    kind: FeatureKind,
    geometry: MapFeature["geometry"],
    properties: Properties,
  ): MapFeature {
    const { file } = this.#options;
    this.#counts[kind] += 1;
    return {
      id: `${file}/${kind}/${this.#counts[kind]}`,
      geometry,
      properties: { file, kind, ...properties },
    };
  }
}

/** Whether nothing of a file could be read, because it is something else. */
function isOther(error: unknown): boolean {
  return (
    error instanceof Error &&
    ((error.name === "XmlDataError" && "path" in error && error.path === "/") ||
      /expected a root element/.test(error.message))
  );
}

/**
 * Gives the features of a file, a few after each piece of it. When it cannot be read to its end, those
 * that were read come first, with the last track as far as it was read. Then it fails, with a message
 * for people.
 */
export async function* readFeatures(
  chunks: AsyncIterable<Uint8Array> | Iterable<string>,
  options: ReadOptions,
): AsyncGenerator<readonly GpxFeature[], void, undefined> {
  const { onProblem, pieceLength } = options;
  const reader = new Reader(options);
  const pieces = parseGpxStream(chunks, saxAdapter, {
    onReport: ({ reason }) => {
      // The others say what GPX does not have, such as elements of a newer version.
      if (reason === "invalid" || reason === "tooMany") {
        onProblem();
      }
    },
    ...(pieceLength !== undefined && { pieceLength }),
  });
  try {
    for await (const piece of pieces) {
      yield reader.add(piece);
    }
  } catch (error) {
    yield reader.end();
    throw isOther(error) ? new Error("This is not a GPX file", { cause: error }) : error;
  }
  yield reader.end();
}
