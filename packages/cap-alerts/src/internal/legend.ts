/** What the colors and dashes mean, drawn as on the map. */
import { type AlertArea, alertStyle } from "@cap-alerts-ts/symbols";
import type { LegendEntry, LegendRequest } from "@map-worker/core/plugin";
import { areaSymbol } from "@map-worker/features/drawing";

const ENTRIES: readonly (readonly [title: string, area: AlertArea])[] = [
  ["Extreme", { severity: "Extreme" }],
  ["Severe", { severity: "Severe" }],
  ["Moderate", { severity: "Moderate" }],
  ["Minor", { severity: "Minor" }],
  ["Severity unknown", { severity: "Unknown" }],
  ["Dashed edge: only possible, as in a watch", { certainty: "Possible" }],
  // No severity is green, so this one is always from an agency, here as MeteoAlarm says it.
  [
    "Green, or another color: given by the agency",
    { severity: "Minor", parameters: { awareness_level: ["1; green; Minor"] } },
  ],
];

/** The legend, which is the same for all layers and whatever is loaded. */
export const alertLegend = (request: LegendRequest): readonly LegendEntry[] =>
  ENTRIES.map(([title, area]) => ({ title, image: areaSymbol(alertStyle(area), request) }));
