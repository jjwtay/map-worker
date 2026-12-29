/** From alerts to what is drawn and found. */
import {
  type AlertProperties,
  alertsToGeoJson,
  type ToGeoJsonOptions,
} from "@cap-alerts-ts/geojson";
import { alertsInForce } from "@cap-alerts-ts/lifecycle";
import type { parseAlert } from "@cap-alerts-ts/parser";
import { type AlertStyle, alertStyle } from "@cap-alerts-ts/symbols";
import { type FeatureField, type FeatureValue, yieldToMessages } from "@map-worker/core/plugin";
import { type AreaReport, labelPlace } from "@map-worker/features/drawing";
import type { Report } from "@map-worker/features/live";

type Alert = ReturnType<typeof parseAlert>;

const DAY = 24 * 3_600_000;
/** The longest until it is looked again which alerts are over. */
const LONGEST = 10 * 60_000;
/** How long to work before letting others go first, in milliseconds. */
const PACE = 8;
/** A time at which every alert with an end is over. */
const NEVER = new Date(8.64e15);
/** Where some agencies have the end of the event. */
const EVENT_END = "eventEndingTime";

interface StyledAlert extends Report {
  readonly style: AlertStyle;
  /** When it was sent, in milliseconds. */
  readonly sentAt: number;
}

/** An alert with a shape. */
export interface PlacedAlert extends StyledAlert, AreaReport {
  readonly geometry: AreaReport["geometry"];
  readonly style: AlertStyle;
}

/** An alert that cannot be drawn. */
interface ShapelessAlert extends StyledAlert {
  readonly geometry: null;
  readonly label?: undefined;
}

/** One area of an alert. */
export type AlertReport = PlacedAlert | ShapelessAlert;

/** The type of each property, so that none is forgotten when there are more. */
const TYPES: Readonly<Record<keyof AlertProperties | "label", FeatureField["type"]>> = {
  label: "string",
  identifier: "string",
  sender: "string",
  sent: "dateTime",
  status: "string",
  msgType: "string",
  scope: "string",
  language: "string",
  event: "string",
  urgency: "string",
  severity: "string",
  certainty: "string",
  effective: "dateTime",
  onset: "dateTime",
  expires: "dateTime",
  senderName: "string",
  headline: "string",
  description: "string",
  instruction: "string",
  web: "string",
  contact: "string",
  areaDesc: "string",
  altitudeFtMsl: "number",
  ceilingFtMsl: "number",
  // These are lists, as JSON.
  category: "string",
  responseType: "string",
  geocodes: "string",
  parameters: "string",
  eventCodes: "string",
};

/** What WFS can ask for. */
export const ALERT_FIELDS: readonly FeatureField[] = Object.entries(TYPES).map(([name, type]) => ({
  name,
  type,
}));

const TIMES: ReadonlySet<string> = new Set(
  ALERT_FIELDS.filter(({ type }) => type === "dateTime").map(({ name }) => name),
);

/** The properties as the store takes them. A time that cannot be read is left out. */
function valuesOf(properties: AlertProperties): Readonly<Record<string, FeatureValue>> {
  return Object.fromEntries(
    Object.entries(properties).flatMap(
      ([name, value]: [string, unknown]): readonly (readonly [string, FeatureValue])[] => {
        if (typeof value === "number") {
          return [[name, value]];
        }
        if (typeof value === "string") {
          return TIMES.has(name) && Number.isNaN(Date.parse(value)) ? [] : [[name, value]];
        }
        return value === undefined ? [] : [[name, JSON.stringify(value)]];
      },
    ),
  );
}

/**
 * The alerts in force at a time. One that has no end is only there for a day after the last loading,
 * since nothing says that it is over.
 */
export function shownAt(alerts: readonly Alert[], now: number, loadedAt: number): readonly Alert[] {
  const inForce = alertsInForce(alerts, new Date(now));
  if (now - loadedAt < DAY) {
    return inForce;
  }
  const endless = new Set(alertsInForce(inForce, NEVER));
  return inForce.filter((alert) => !endless.has(alert));
}

/** When to look again which alerts are over. */
export function nextLook(alerts: readonly Alert[], now: number, loadedAt: number): number {
  const ends = alerts.flatMap(({ info = [] }) =>
    info.flatMap(({ expires, parameter = [] }) => [
      Date.parse(expires ?? ""),
      ...parameter
        .filter(({ valueName }) => valueName === EVENT_END)
        .map(({ value }) => Date.parse(value)),
    ]),
  );
  // A loop, since there can be too many for the arguments of a function.
  let next = now + LONGEST;
  for (const end of [...ends, loadedAt + DAY]) {
    if (end > now && end < next) {
      next = end;
    }
  }
  return next;
}

/** What to know for turning alerts into reports. */
export type ReportOptions = Pick<ToGeoJsonOptions, "languages" | "shapeOf">;

function reportsOf(alert: Alert, options: ReportOptions): readonly AlertReport[] {
  return alertsToGeoJson([alert], options).features.map(({ id, geometry, properties }) => {
    const style = alertStyle(properties);
    const sentAt = Date.parse(properties.sent);
    const report = {
      id: String(id),
      properties: { ...valuesOf(properties), label: style.label },
      style,
      sentAt: Number.isNaN(sentAt) ? 0 : sentAt,
    };
    return geometry === null
      ? { ...report, geometry }
      : { ...report, geometry, label: labelPlace(geometry) };
  });
}

/** Turns alerts into reports. It keeps them, since an area can have thousands of positions. */
export class ReportMaker {
  readonly #options: ReportOptions;
  readonly #kept = new WeakMap<Alert, readonly AlertReport[]>();

  constructor(options: ReportOptions) {
    this.#options = options;
  }

  /** The areas of alerts, each once. It lets images go first in between. */
  async reportsOf(alerts: readonly Alert[]): Promise<readonly AlertReport[]> {
    const all = new Map<string, AlertReport>();
    let since = performance.now();
    for (const alert of alerts) {
      const reports = this.#kept.get(alert) ?? reportsOf(alert, this.#options);
      this.#kept.set(alert, reports);
      for (const report of reports) {
        all.set(report.id, report);
      }
      if (performance.now() - since > PACE) {
        await yieldToMessages();
        since = performance.now();
      }
    }
    return [...all.values()];
  }
}
