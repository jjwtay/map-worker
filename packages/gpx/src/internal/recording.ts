/** What was recorded along a track or a route, for its profile. */
import { type Sensors, sensorsOf } from "@gpx-ts/extensions";
import type { StatsPoint } from "@gpx-ts/stats";
import type { ShapePositions } from "@map-worker/features/drawing";

/** The names of the values, with that of the elevation first. */
const VALUES = ["elevation", "heartRate", "cadence", "power", "speed", "temperature"] as const;

/** A point as it is kept while a file is read. Its extensions would need far more memory. */
export interface RecordedPoint extends StatsPoint {
  readonly sensors: Pick<Sensors, Exclude<(typeof VALUES)[number], "elevation">>;
}

/** Lists with an item for each position. Those that would have nothing are not there. */
export interface Recording extends ShapePositions {
  /** In milliseconds since 1970. */
  readonly time?: Float64Array;
  readonly values: readonly (readonly [name: (typeof VALUES)[number], list: Float32Array])[];
}

/** The point without what is not kept. */
export function recordedPoint(point: StatsPoint & Parameters<typeof sensorsOf>[0]): RecordedPoint {
  const { lat, lon, ele, time } = point;
  return { lat, lon, ele, time, sensors: sensorsOf(point) };
}

/** A date with a time, and maybe its zone. Browsers differ in what else they take for a time. */
const DATE_TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(Z|[+-]\d\d:\d\d)?$/;

/** A time in milliseconds, or `NaN`. Without a zone it is UTC, as GPX says. */
function timeOf(text: string | undefined): number {
  const [time, zone] = DATE_TIME.exec(text?.trim() ?? "") ?? [];
  return time === undefined ? Number.NaN : Date.parse(zone === undefined ? `${time}Z` : time);
}

function valueOf({ ele, sensors }: RecordedPoint, name: (typeof VALUES)[number]): number {
  return (name === "elevation" ? ele : sensors[name]) ?? Number.NaN;
}

const hasNumber = (list: Float32Array | Float64Array): boolean =>
  list.some((value) => !Number.isNaN(value));

/** Puts the points of all lines into lists. */
export function recordingOf(lines: readonly (readonly RecordedPoint[])[]): Recording {
  const points = lines.flat();
  const parts = new Uint32Array(lines.length);
  let start = 0;
  for (const [index, line] of lines.entries()) {
    parts[index] = start;
    start += line.length;
  }
  const positions = new Float64Array(2 * points.length);
  for (const [index, { lat, lon }] of points.entries()) {
    positions[2 * index] = lon;
    positions[2 * index + 1] = lat;
  }
  const time = Float64Array.from(points, (point) => timeOf(point.time));
  const values = VALUES.map(
    (name) => [name, Float32Array.from(points, (point) => valueOf(point, name))] as const,
  );
  return {
    positions,
    parts,
    ...(hasNumber(time) && { time }),
    values: values.filter(([, list]) => hasNumber(list)),
  };
}
