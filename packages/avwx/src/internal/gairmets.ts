import { parseGairmets } from "@avwx-ts/awc-parser/gairmet";
import type { GairmetProperties } from "@avwx-ts/geojson";
import { gairmetsToGeoJson } from "@avwx-ts/geojson/awc";
import { gairmetStyle } from "@avwx-ts/symbols";
import type { FeatureField } from "@map-worker/core/plugin";
import { saxAdapter } from "@xmlez/adapter-sax";

import { labelPlace } from "./label-place.js";
import type { ReadReports, Report } from "./report.js";

const HOUR = 3_600_000;
/** How long after a moment the next one is. */
const STEP = 3 * HOUR;

/** The type of each property, so that none is forgotten when there are more. */
const TYPES: Readonly<
  Record<keyof GairmetProperties | "label" | "baseIsFreezingLevel", FeatureField["type"]>
> = {
  product: "string",
  label: "string",
  hazard: "string",
  severity: "string",
  dueTo: "string",
  baseFtMsl: "number",
  baseIsFreezingLevel: "boolean",
  topFtMsl: "number",
  levelFtMsl: "number",
  freezingLevelBaseFtMsl: "number",
  freezingLevelTopFtMsl: "number",
  validAt: "dateTime",
  issuedAt: "dateTime",
  expiresAt: "dateTime",
  forecastHour: "number",
  series: "string",
  tag: "string",
};

/** What WFS can ask for. */
export const GAIRMET_FIELDS: readonly FeatureField[] = Object.entries(TYPES).map(
  ([name, type]) => ({ name, type }),
);

/** A height as a number, for filters. The freezing level is none. */
function feetOf(altitude: GairmetProperties["baseFtMsl"]): number | undefined {
  return altitude === "SFC" ? 0 : typeof altitude === "number" ? altitude : undefined;
}

function heightsOf(properties: GairmetProperties): Readonly<Record<string, number>> {
  const heights = {
    baseFtMsl: feetOf(properties.baseFtMsl),
    topFtMsl: feetOf(properties.topFtMsl),
    levelFtMsl: feetOf(properties.levelFtMsl),
    freezingLevelBaseFtMsl: feetOf(properties.freezingLevelBaseFtMsl),
    freezingLevelTopFtMsl: feetOf(properties.freezingLevelTopFtMsl),
  };
  return Object.fromEntries(
    Object.entries(heights).flatMap(([name, feet]) => (feet === undefined ? [] : [[name, feet]])),
  );
}

/** When a snapshot is shown: from its moment to the next one, and the first of an issue at once. */
function timesOf({ validAt, issuedAt }: GairmetProperties): Pick<Report, "startsAt" | "endsAt"> {
  const moment = Date.parse(validAt);
  if (Number.isNaN(moment)) {
    return {};
  }
  const isFirst = moment - Date.parse(issuedAt) < HOUR;
  return { ...(!isFirst && { startsAt: moment }), endsAt: moment + STEP };
}

/**
 * Reads the G-AIRMETs of a file of the Aviation Weather Center, of the latest issue of each series.
 *
 * @throws Error when it is another document.
 */
export function readGairmets(xml: string): ReadReports {
  let problems = 0;
  const onReport = (): void => {
    problems += 1;
  };
  const { features } = gairmetsToGeoJson(parseGairmets(xml, saxAdapter, { onReport }), {
    onReport,
  });
  const latest = new Map<string, number>();
  for (const { properties } of features) {
    const { series, issuedAt } = properties;
    latest.set(series, Math.max(latest.get(series) ?? -Infinity, Date.parse(issuedAt)));
  }
  const names = new Map<string, number>();
  const reports = features
    .filter(({ properties: { series, issuedAt } }) => Date.parse(issuedAt) === latest.get(series))
    .map(({ geometry, properties }): Report => {
      const { series, tag, hazard, severity, dueTo, issuedAt, validAt, expiresAt } = properties;
      const name = [series, tag ?? "", hazard ?? "", validAt].join("/");
      const count = (names.get(name) ?? 0) + 1;
      names.set(name, count);
      const style = gairmetStyle(properties);
      return {
        id: count === 1 ? name : `${name}/${count}`,
        geometry,
        properties: {
          product: properties.product,
          series,
          issuedAt,
          validAt,
          expiresAt,
          forecastHour: properties.forecastHour,
          ...(tag !== undefined && { tag }),
          ...(hazard !== undefined && { hazard }),
          ...(severity !== undefined && { severity }),
          ...(dueTo !== undefined && { dueTo }),
          ...heightsOf(properties),
          ...(properties.baseFtMsl === "FZL" && { baseIsFreezingLevel: true }),
          label: style.label,
        },
        style,
        // The line of a freezing level can be closed, and its text is still on the line.
        label: labelPlace(geometry, style.fillOpacity > 0),
        ...timesOf(properties),
      };
    });
  return { reports, problems };
}
