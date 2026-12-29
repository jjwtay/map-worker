/** The fields of the features, and what a file says for them. */
import type { FeatureField, FeatureValue, MapFeature } from "@map-worker/core/plugin";
import type { Gpx11Document } from "@gpx-ts/parser";
import type { GpxStats } from "@gpx-ts/stats";

type Gpx = Gpx11Document["gpx"];
export type Track = NonNullable<Gpx["trk"]>[number];
export type Route = NonNullable<Gpx["rte"]>[number];
export type Waypoint = NonNullable<Gpx["wpt"]>[number];

export type FeatureKind = "track" | "route" | "waypoint";

/** All features have these. What there is not is `null`. */
export const FIELDS: readonly FeatureField[] = [
  { name: "file", type: "string" },
  { name: "kind", type: "string" },
  { name: "name", type: "string" },
  { name: "cmt", type: "string" },
  { name: "desc", type: "string" },
  { name: "src", type: "string" },
  { name: "type", type: "string" },
  { name: "number", type: "integer" },
  { name: "sym", type: "string" },
  { name: "links", type: "string" },
  { name: "time", type: "dateTime" },
  { name: "elevation", type: "number" },
  { name: "start", type: "dateTime" },
  { name: "end", type: "dateTime" },
  { name: "duration", type: "number" },
  { name: "movingDuration", type: "number" },
  { name: "distance", type: "number" },
  { name: "gain", type: "number" },
  { name: "loss", type: "number" },
  { name: "lowest", type: "number" },
  { name: "highest", type: "number" },
];

/** A feature that is in no list yet, so it has no id. */
export type Properties = MapFeature["properties"];

/** What all kinds can have. */
function described({ name, cmt, desc, src, type, link }: Track | Route | Waypoint): Properties {
  return {
    name: name ?? null,
    cmt: cmt ?? null,
    desc: desc ?? null,
    src: src ?? null,
    type: type ?? null,
    links: link === undefined ? null : JSON.stringify(link),
  };
}

const finite = (value: number | undefined): FeatureValue =>
  value !== undefined && Number.isFinite(value) ? value : null;

/** The properties of a waypoint, whose `stats` have its time. */
export function waypointProperties(waypoint: Waypoint, { start }: GpxStats): Properties {
  return {
    ...described(waypoint),
    sym: waypoint.sym ?? null,
    elevation: finite(waypoint.ele),
    time: start?.toISOString() ?? null,
  };
}

/** The properties of a track or a route. */
export function lineProperties(line: Track | Route, stats: GpxStats): Properties {
  const { distance, start, end, duration, movingDuration, elevation } = stats;
  return {
    ...described(line),
    // The parser leaves it to others whether a number is a whole one.
    number: line.number !== undefined && Number.isSafeInteger(line.number) ? line.number : null,
    start: start?.toISOString() ?? null,
    end: end?.toISOString() ?? null,
    duration: finite(duration),
    movingDuration: finite(movingDuration),
    distance,
    gain: finite(elevation?.gain),
    loss: finite(elevation?.loss),
    lowest: finite(elevation?.min),
    highest: finite(elevation?.max),
  };
}
