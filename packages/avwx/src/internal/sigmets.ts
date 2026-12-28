import { parseSigmets } from "@avwx-ts/awc-parser/sigmet";
import type { SigmetProperties } from "@avwx-ts/geojson";
import { sigmetsToGeoJson } from "@avwx-ts/geojson/awc";
import { sigmetStyle } from "@avwx-ts/symbols";
import type { FeatureField } from "@map-worker/core/plugin";
import { saxAdapter } from "@xmlez/adapter-sax";

import { labelPlace } from "./label-place.js";
import type { ReadReports, Report } from "./report.js";

/** The type of each property, so that none is forgotten when there are more. */
const TYPES: Readonly<
  Record<Exclude<keyof SigmetProperties, "expectedAt"> | "label", FeatureField["type"]>
> = {
  product: "string",
  label: "string",
  hazard: "string",
  qualifier: "string",
  baseFtMsl: "number",
  topFtMsl: "number",
  validFrom: "dateTime",
  validTo: "dateTime",
  movementDirection: "string",
  movementSpeedKt: "number",
  change: "string",
  firId: "string",
  firName: "string",
  seriesId: "string",
  rawText: "string",
};

/** What WFS can ask for. */
export const SIGMET_FIELDS: readonly FeatureField[] = Object.entries(TYPES).map(([name, type]) => ({
  name,
  type,
}));

const nameOf = ({ firId, seriesId, validFrom, hazard }: SigmetProperties): string =>
  [firId, seriesId, validFrom, hazard].map((part) => part ?? "").join("/");

/**
 * Reads the SIGMETs of a file of the Aviation Weather Center.
 *
 * @throws Error when it is another document.
 */
export function readSigmets(xml: string): ReadReports {
  let problems = 0;
  const onReport = (): void => {
    problems += 1;
  };
  const { features } = sigmetsToGeoJson(parseSigmets(xml, saxAdapter, { onReport }), { onReport });
  const names = new Map<string, number>();
  const reports = features.map(({ geometry, properties }): Report => {
    const name = nameOf(properties);
    const count = (names.get(name) ?? 0) + 1;
    names.set(name, count);
    const style = sigmetStyle(properties);
    const endsAt = Date.parse(properties.validTo ?? "");
    const { expectedAt: _, ...own } = properties;
    return {
      id: count === 1 ? name : `${name}/${count}`,
      geometry,
      properties: { ...own, label: style.label },
      style,
      label: labelPlace(geometry),
      ...(!Number.isNaN(endsAt) && { endsAt }),
    };
  });
  return { reports, problems };
}
