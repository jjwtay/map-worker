import { parsePireps } from "@avwx-ts/awc-parser/pirep";
import type { PirepProperties } from "@avwx-ts/geojson";
import { pirepsToGeoJson } from "@avwx-ts/geojson/awc";
import { pirepSymbol } from "@avwx-ts/symbols";
import type { FeatureField } from "@map-worker/core/plugin";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { AvwxPirepLayer } from "../types.js";
import { uniqueIds } from "./ids.js";
import type { SymbolReport } from "@map-worker/features/drawing";
import type { ReadReports } from "./report.js";

/** How long a report is shown. The files have them for about 90 minutes, so this is for when no file can be loaded. */
const LONGEST = 2 * 3_600_000;

/** The type of each property, so that none is forgotten when there are more. */
const TYPES: Readonly<Record<keyof PirepProperties | "label", FeatureField["type"]>> = {
  product: "string",
  label: "string",
  observedAt: "dateTime",
  reportType: "string",
  isUrgent: "boolean",
  aircraftType: "string",
  altitudeFtMsl: "number",
  // These three are lists, as JSON.
  turbulence: "string",
  icing: "string",
  clouds: "string",
  temperatureC: "number",
  windDirectionDeg: "number",
  windIsVariable: "boolean",
  windSpeedKt: "number",
  windGustKt: "number",
  visibilitySm: "number",
  weather: "string",
  positionIsDoubtful: "boolean",
  rawText: "string",
};

/** What WFS can ask for. */
export const PIREP_FIELDS: readonly FeatureField[] = Object.entries(TYPES).map(([name, type]) => ({
  name,
  type,
}));

const NONE = 1;
const UNKNOWN = 2;
const SEVERE = 7;
/** How bad each intensity is. */
const RANKS: ReadonlyMap<string | undefined, number> = new Map([
  ["NEG", NONE],
  ["NEGclr", NONE],
  ["SMTH-LGT", 3],
  ["TRC", 3],
  ["TRC-LGT", 3],
  ["LGT", 3],
  ["LGT-MOD", 4],
  ["MOD", 5],
  ["MOD-SEV", 6],
  ["HVY", SEVERE],
  ["SEV", SEVERE],
  ["MOD-EXTM", 8],
  ["SEV-EXTM", 8],
  ["EXTM", 8],
]);

/** What is worse is drawn over what is not. A report of neither turbulence nor icing is the lowest. */
function rankOf({ turbulence = [], icing = [], isUrgent }: PirepProperties): number {
  const isSevere = isUrgent === true || turbulence.some(({ type }) => type === "LLWS");
  return Math.max(
    isSevere ? SEVERE : 0,
    ...[...turbulence, ...icing].map(({ intensity }) => RANKS.get(intensity) ?? UNKNOWN),
  );
}

/**
 * Reads the reports of aircraft of a file of the Aviation Weather Center. Without `plainReports`,
 * those of neither turbulence nor icing are left out, unless they are urgent.
 *
 * @throws Error when it is another document.
 */
export function readPireps(
  xml: string,
  { plainReports = false }: Pick<AvwxPirepLayer, "plainReports">,
): ReadReports<SymbolReport> {
  let problems = 0;
  const onReport = (): void => {
    problems += 1;
  };
  const { features } = pirepsToGeoJson(parsePireps(xml, saxAdapter, { onReport }), { onReport });
  const idOf = uniqueIds();
  const shown = features.filter(({ properties }) => plainReports || rankOf(properties) > 0);
  const reports = shown.map(({ geometry, properties }): SymbolReport => {
    const { turbulence, icing, clouds, ...own } = properties;
    const { observedAt = "", aircraftType = "" } = own;
    const time = Date.parse(observedAt);
    const symbol = pirepSymbol(properties);
    return {
      id: idOf([observedAt, aircraftType, geometry.coordinates.join(",")].join("/")),
      geometry,
      properties: {
        ...own,
        ...(turbulence !== undefined && { turbulence: JSON.stringify(turbulence) }),
        ...(icing !== undefined && { icing: JSON.stringify(icing) }),
        ...(clouds !== undefined && { clouds: JSON.stringify(clouds) }),
        label: symbol.label,
      },
      size: { width: symbol.width, height: symbol.height },
      symbol: () => symbol,
      imageKey: symbol.key,
      rank: rankOf(properties),
      time: Number.isNaN(time) ? 0 : time,
      ...(!Number.isNaN(time) && { endsAt: time + LONGEST }),
    };
  });
  return { reports, problems };
}
