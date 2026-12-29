import type { CapAlertsFetcher } from "@map-worker/cap-alerts";

import { alertXml, feedXml, type TestAlert } from "../../alert-xml.ts";

/** An alert ends some seconds after the worker began. */
const SOON = 5 / 60;

const ALERTS: Readonly<Record<string, TestAlert>> = {
  // The severe one comes first in the feed, and is still on top.
  severe: { identifier: "severe", event: "Storm", box: [0, -10, 20, 10] },
  minor: { identifier: "minor", event: "Fog", severity: "Minor" },
  soon: { identifier: "soon", event: "Rain", box: [40, -10, 60, 10], endsIn: SOON },
  test: { identifier: "test", status: "Test", box: [80, -10, 100, 10] },
  coded: { identifier: "coded", event: "Snow", box: null },
};

const FILES: ReadonlyMap<string, string> = new Map(
  Object.entries(ALERTS).map(([name, alert]) => [`https://a.example/${name}`, alertXml(alert)]),
);

const fetcher: CapAlertsFetcher = async (url) => {
  const file = url.endsWith("/feed")
    ? feedXml(Object.fromEntries([...FILES.keys()].map((link) => [link, "2026-12-28T00:00:00Z"])))
    : FILES.get(url);
  return new Response(file ?? null, { status: file === undefined ? 404 : 200 });
};

export default fetcher;
