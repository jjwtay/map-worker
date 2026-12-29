import { parseSigmets } from "@avwx-ts/awc-parser/sigmet";
import type { SigmetProperties } from "@avwx-ts/geojson";
import { sigmetsToGeoJson } from "@avwx-ts/geojson/awc";
import { sigmetStyle } from "@avwx-ts/symbols";
import type { FeatureField } from "@map-worker/core/plugin";
import { type AreaReport, type AreaStyle, labelPlace } from "@map-worker/features/drawing";
import { saxAdapter } from "@xmlez/adapter-sax";

import { uniqueIds } from "./ids.js";
import type { ReadReports } from "./report.js";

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

/** The ends of lines are round, so these are dots. */
const DOTS = [1, 6] as const;

const nameOf = ({ firId, seriesId, validFrom, hazard }: SigmetProperties): string =>
  [firId, seriesId, validFrom, hazard].map((part) => part ?? "").join("/");

/** The style of a SIGMET until it begins. */
export const upcomingStyle = (style: AreaStyle): AreaStyle => ({ ...style, dashes: DOTS });

/** How a SIGMET is shown until it begins: with a dotted edge, and the time in its texts. */
function upcoming(active: AreaReport, startsAt: number): AreaReport {
  const { style, properties } = active;
  const time = new Date(startsAt).toISOString().slice(11, 16);
  const label = `${properties.label}, from ${time} UTC`;
  return {
    ...active,
    properties: { ...properties, label },
    style: {
      ...upcomingStyle(style),
      text: `${style.text}\nFROM ${time.replace(":", "")}Z`,
    },
    endsAt: startsAt,
  };
}

/**
 * Reads the SIGMETs of a file of the Aviation Weather Center. One that begins later is there twice,
 * with the same id: as it is until then, and from then on.
 *
 * @throws Error when it is another document.
 */
export function readSigmets(xml: string): ReadReports<AreaReport> {
  let problems = 0;
  const onReport = (): void => {
    problems += 1;
  };
  const { features } = sigmetsToGeoJson(parseSigmets(xml, saxAdapter, { onReport }), { onReport });
  const idOf = uniqueIds();
  const now = Date.now();
  const reports = features.flatMap(({ geometry, properties }): readonly AreaReport[] => {
    const { expectedAt: _, ...own } = properties;
    const style = sigmetStyle(properties);
    const startsAt = Date.parse(properties.validFrom ?? "");
    const endsAt = Date.parse(properties.validTo ?? "");
    const active: AreaReport = {
      id: idOf(nameOf(properties)),
      geometry,
      properties: { ...own, label: style.label },
      style,
      label: labelPlace(geometry),
      ...(!Number.isNaN(endsAt) && { endsAt }),
    };
    // It changes its look by itself when it begins, also when no file can be loaded then.
    return startsAt > now ? [upcoming(active, startsAt), { ...active, startsAt }] : [active];
  });
  return { reports, problems };
}
