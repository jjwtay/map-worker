/** Finds out what a legend has to draw for a rule: a line or a circle. */
import type { FeatureFilter, FeatureSource } from "@map-worker/core/plugin";
import type { SymbolKind } from "@map-worker/features/drawing";
import { MemoryStore } from "@map-worker/features/store";

import { FIELDS } from "./fields.js";

const KIND = "kind";
const WAYPOINT: FeatureFilter = { op: "=", field: KIND, value: "waypoint" };
const LINE: FeatureFilter = { op: "not", filter: WAYPOINT };

/** Whether a filter fits any waypoint, or any track or route. */
async function fits(
  store: Pick<FeatureSource, "query">,
  layer: string,
  { filter, among }: { readonly filter: FeatureFilter | undefined; readonly among: FeatureFilter },
  signal: AbortSignal,
): Promise<boolean> {
  const filters = filter === undefined ? [among] : [among, filter];
  const { features } = await store.query(
    { layer, filter: { op: "and", filters }, fields: [], geometry: false, limit: 1 },
    signal,
  );
  return features.length > 0;
}

/** One feature of each kind that has nothing else, for when there are no others yet. */
const EXAMPLES = "examples";
const examples = new MemoryStore([
  {
    name: EXAMPLES,
    fields: FIELDS,
    features: ["track", "route", "waypoint"].map((kind) => ({
      id: kind,
      geometry: null,
      properties: { [KIND]: kind },
    })),
  },
]);

/**
 * What the features are that a filter fits. When it fits both, it is a line, since a file is mostly
 * about its tracks.
 */
export async function symbolKindOf(
  store: Pick<FeatureSource, "query">,
  layer: string,
  filter: FeatureFilter | undefined,
  signal: AbortSignal,
): Promise<SymbolKind> {
  for (const [source, name] of [
    [store, layer],
    [examples, EXAMPLES],
  ] as const) {
    if (await fits(source, name, { filter, among: LINE }, signal)) {
      return "line";
    }
    if (await fits(source, name, { filter, among: WAYPOINT }, signal)) {
      return "point";
    }
  }
  return "line";
}
