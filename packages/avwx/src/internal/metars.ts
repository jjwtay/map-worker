import { parseMetars } from "@avwx-ts/awc-parser/metar";
import { parseStations } from "@avwx-ts/awc-parser/station";
import type { MetarProperties } from "@avwx-ts/geojson";
import { metarsToGeoJson, stationsToGeoJson } from "@avwx-ts/geojson/awc";
import { stationSymbol, type StationSymbolOptions } from "@avwx-ts/symbols";
import { type FeatureField, yieldToMessages } from "@map-worker/core/plugin";
import type { Size, SymbolReport } from "@map-worker/toolkit/drawing";
import { fieldsOf } from "@map-worker/toolkit/store";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { AvwxMetarLayer } from "../types.js";
import { uniqueIds } from "./ids.js";
import type { ReadReports } from "./report.js";

/** How long a report is shown. The files have them for about 90 minutes, so this is for when no file can be loaded. */
const LONGEST = 2 * 3_600_000;
/** How many reports to read before letting images go first. */
const CHUNK = 500;

/** The room of a station plot. Its image is larger, for wind barbs of all directions, but mostly empty. */
export const STATION_ROOM: Size = { width: 110, height: 80 };

/** The type of each property, so that none is forgotten when there are more. */
const TYPES: Readonly<Record<keyof MetarProperties | "label", FeatureField["type"]>> = {
  product: "string",
  label: "string",
  stationId: "string",
  observedAt: "dateTime",
  reportType: "string",
  flightCategory: "string",
  ceilingFtAgl: "number",
  visibilitySm: "number",
  visibilityIsMore: "boolean",
  verticalVisibilityFt: "number",
  weather: "string",
  // A list, as JSON.
  clouds: "string",
  windDirectionDeg: "number",
  windIsVariable: "boolean",
  windSpeedKt: "number",
  windGustKt: "number",
  temperatureC: "number",
  dewpointC: "number",
  altimeterInHg: "number",
  seaLevelPressureHpa: "number",
  elevationM: "number",
  rawText: "string",
};

/** What WFS can ask for. */
export const METAR_FIELDS = fieldsOf(TYPES);

/**
 * Reads the METARs of a file of the Aviation Weather Center, in steps, since there are thousands.
 *
 * @throws Error when it is another document.
 */
export async function readMetars(
  xml: string,
  signal: AbortSignal,
  { units }: Pick<AvwxMetarLayer, "units">,
): Promise<ReadReports<SymbolReport>> {
  let problems = 0;
  const onReport = (): void => {
    problems += 1;
  };
  const rest = async (): Promise<void> => {
    await yieldToMessages();
    signal.throwIfAborted();
  };
  const response = parseMetars(xml, saxAdapter, { onReport });
  await rest();
  const { features } = metarsToGeoJson(response, { onReport });
  const idOf = uniqueIds();
  const reports: SymbolReport[] = [];
  for (const [index, { geometry, properties }] of features.entries()) {
    if (index % CHUNK === 0) {
      await rest();
    }
    const { clouds, ...own } = properties;
    const time = Date.parse(own.observedAt ?? "");
    const options: StationSymbolOptions = {
      isSouthern: (geometry.coordinates[1] ?? 0) < 0,
      ...(units !== undefined && { units }),
    };
    const { label, width, height } = stationSymbol(properties, options);
    const { windDirectionDeg: wind } = own;
    reports.push({
      id: idOf(own.stationId ?? geometry.coordinates.join(",")),
      geometry,
      properties: {
        ...own,
        ...(clouds !== undefined && { clouds: JSON.stringify(clouds) }),
        label,
      },
      size: { width, height },
      // All of them together would take many megabytes, and only few are drawn.
      symbol: (north) =>
        // Only the wind barb turns. The texts stay upright.
        stationSymbol(
          wind === undefined ? properties : { ...properties, windDirectionDeg: wind + north },
          options,
        ),
      hasDirection: wind !== undefined,
      rank: 0,
      time: Number.isNaN(time) ? 0 : time,
      ...(!Number.isNaN(time) && { endsAt: time + LONGEST }),
    });
  }
  return { reports, problems };
}

/**
 * Gives the ids of the stations that send TAFs, which are mostly the larger airports, of a file with
 * all stations.
 *
 * @throws Error when it is another document.
 */
export function readTafStations(xml: string): ReadonlySet<string> {
  const { features } = stationsToGeoJson(parseStations(xml, saxAdapter));
  return new Set(
    features.flatMap(({ properties: { stationId, reports } }) =>
      reports?.includes("TAF") ? stationId : [],
    ),
  );
}
