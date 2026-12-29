/** The layer of the demo, and its colors. */
import type { GpxLayer } from "@map-worker/gpx";

import { madeUpFiles } from "./made-up.js";

/** Any of these words in the type of a track, also with a capital letter. */
const type = (...words: readonly string[]) =>
  ({
    op: "or",
    filters: words
      .flatMap((word) => [word, `${word.charAt(0).toUpperCase()}${word.slice(1)}`])
      .map((word) => ({ op: "like", field: "type", pattern: `%${word}%` }) as const),
  }) as const;
const kind = (value: string) => ({ op: "=", field: "kind", value }) as const;

// These three can be told apart by people who are color-blind.
export const LAYER: GpxLayer = {
  name: "tracks",
  title: "Tracks",
  files: madeUpFiles(),
  style: { strokeWidth: 3, pointRadius: 6 },
  rules: [
    { title: "Waypoints", filter: kind("waypoint"), style: { fill: "#ffffff", stroke: "#191919" } },
    { title: "Planned routes", filter: kind("route"), style: { stroke: "#191919" } },
    { title: "Cycling", filter: type("cycling", "biking"), style: { stroke: "#1757ac" } },
    { title: "Hiking", filter: type("hiking", "walking"), style: { stroke: "#d9541e" } },
    { title: "Running", filter: type("running"), style: { stroke: "#00a383" } },
    { title: "Other tracks", style: { stroke: "#666666" } },
  ],
};
