import { parseAlert } from "@cap-alerts-ts/parser";
import { ReportLayer } from "@map-worker/features/live";
import { saxAdapter } from "@xmlez/adapter-sax";
import { describe, expect, it } from "vitest";

import {
  ALERT_FIELDS,
  nextLook,
  ReportMaker,
  type ReportOptions,
  shownAt,
} from "../src/internal/reports.ts";
import { alertXml, type TestAlert } from "./alert-xml.ts";

const SQUARE = [
  [50, 0],
  [60, 0],
  [60, 10],
  [50, 0],
] as const;
const HOUR = 3_600_000;
const read = (alerts: readonly TestAlert[]) =>
  alerts.map((alert) => parseAlert(alertXml(alert), saxAdapter));
const reportsOf = async (alerts: ReturnType<typeof read>, options: ReportOptions = {}) =>
  new ReportMaker(options).reportsOf(alerts);
const shown = (alerts: readonly TestAlert[], loadedHoursAgo = 0, now = Date.now()) =>
  shownAt(read(alerts), now, now - loadedHoursAgo * HOUR).map(({ identifier }) => identifier);

describe("shownAt", () => {
  it("has only alerts in force, and no tests", () => {
    expect(
      shown([
        { identifier: "a" },
        { identifier: "over", endsIn: -1 },
        { identifier: "test", status: "Test" },
        { identifier: "old" },
        { identifier: "new", msgType: "Update", replaces: ["old"] },
        { identifier: "gone" },
        { identifier: "cancel", msgType: "Cancel", replaces: ["gone"] },
      ]),
    ).toEqual(["a", "new"]);
  });

  it("has one without an end for a day after the last loading, and one with an end until then", () => {
    const alerts = [
      { identifier: "endless", endsIn: null },
      { identifier: "long", endsIn: 9999 },
    ];
    expect(shown(alerts, 23)).toEqual(["endless", "long"]);
    expect(shown(alerts, 25)).toEqual(["long"]);
  });
});

describe("nextLook", () => {
  it("is when the next alert can end, but never long from now", () => {
    const now = Date.now();
    const minutes = (alerts: readonly TestAlert[], loadedHoursAgo = 0) =>
      (nextLook(read(alerts), now, now - loadedHoursAgo * HOUR) - now) / 60_000;
    expect(minutes([{ endsIn: -5 }, { endsIn: 8 }, { endsIn: 3 }])).toBeCloseTo(3, 1);
    expect(minutes([{ endsIn: 500 }])).toBe(10);
    expect(minutes([])).toBe(10);
    expect(minutes([{ endsIn: null }], 23.9)).toBeCloseTo(6, 1);
  });
});

describe("ReportMaker", () => {
  it("has what the alert says, its style and a place for its text", async () => {
    const [report] = await reportsOf(read([{ certainty: "Possible" }]));
    expect(report?.properties).toMatchObject({
      event: "Flood",
      severity: "Severe",
      headline: "Flood until later",
      label: "Flood, severe, possible, expected soon",
      category: '["Met"]',
      geocodes: '{"UGC":["MDC031"]}',
    });
    expect(report?.style).toMatchObject({ color: "#ef6c00", text: "Flood", dashes: [8, 4] });
    expect(report?.geometry?.type).toBe("Polygon");
    expect(report?.label?.places.length).toBeGreaterThan(0);
  });

  it("keeps an alert without a shape", async () => {
    expect(await reportsOf(read([{ box: null }]))).toMatchObject([
      { geometry: null, properties: { areaDesc: "Somewhere" } },
    ]);
  });

  it("takes the shape of a code when there is none in the alert", async () => {
    const shape = { type: "Polygon", coordinates: [SQUARE] } as const;
    const shapeOf: ReportOptions["shapeOf"] = ({ kind, code }) =>
      kind === "UGC" && code === "MDC031"
        ? { ...shape, coordinates: shape.coordinates.map((ring) => ring.map((at) => [...at])) }
        : undefined;
    const [coded, own] = await reportsOf(read([{ box: null }, { identifier: "2" }]), { shapeOf });
    expect(coded?.geometry).toEqual(shape);
    expect(own?.geometry).not.toEqual(shape);
  });

  it("makes the reports of an alert once", async () => {
    const alerts = read([{}]);
    const maker = new ReportMaker({});
    const [first] = await maker.reportsOf(alerts);
    expect((await maker.reportsOf(alerts))[0]).toBe(first);
  });

  it("has the language that is wanted", async () => {
    const alerts = read([{ translated: { fr: "Inondation" } }]);
    const events = async (languages: readonly string[]) =>
      (await reportsOf(alerts, { languages })).map(({ properties }) => properties["event"]);
    expect(await events([])).toEqual(["Flood"]);
    expect(await events(["fr", "en"])).toEqual(["Inondation"]);
  });

  it("has an alert once that is there twice", async () => {
    expect(await reportsOf(read([{}, {}]))).toHaveLength(1);
  });

  it("fits the fields, also with a time that cannot be read", async () => {
    const [alert] = read([{}]);
    if (alert === undefined) throw new Error("no alert");
    const info = alert.info?.map((each) => ({ ...each, onset: "soon" })) ?? [];
    const reports = await reportsOf([{ ...alert, info }]);
    expect(reports[0]?.properties).not.toHaveProperty("onset");
    const layer = new ReportLayer("alerts", ALERT_FIELDS);
    expect(await layer.replace(reports, Date.now())).toBe(true);
    const names = ALERT_FIELDS.map(({ name }) => name);
    for (const name of Object.keys(reports[0]?.properties ?? {})) expect(names).toContain(name);
  });
});
