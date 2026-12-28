import type { AvwxFetcher } from "@map-worker/avwx";

import { gairmetXml } from "../../gairmet-xml.ts";
import { pirepXml } from "../../pirep-xml.ts";
import { sigmetXml } from "../../sigmet-xml.ts";

const EAST = [
  [170, -10],
  [-170, -10],
  [-170, 10],
  [170, 10],
  [170, -10],
] as const;

/** Answers without the network: a square, a SIGMET over the antimeridian, and one that ends soon.
 * The G-AIRMETs are a snapshot of one moment. */
const fetcher: AvwxFetcher = async (url) => {
  const soon = [
    [40, -10],
    [60, -10],
    [60, 10],
    [40, 10],
    [40, -10],
  ] as const;
  if (url === "https://aviationweather.gov/data/cache/gairmets.cache.xml.gz") {
    const [now, later] = [0, 3].map((hours) => new Date(Date.now() + hours * 3_600_000));
    return new Response(
      gairmetXml([
        { hazard: "TURB-LO", validAt: now },
        { hazard: "IFR", series: "SIERRA", validAt: later },
      ]),
    );
  }
  if (url === "https://aviationweather.gov/data/cache/aircraftreports.cache.xml.gz") {
    // The worst is the first in the file, and still on top.
    return new Response(
      pirepXml([
        { aircraft: "WORST", turbulence: "SEV" },
        { aircraft: "PLAIN" },
        { aircraft: "ICY", at: [10, 0], icing: "MOD" },
        { aircraft: "OLD", at: [-10, 0], age: 121 },
      ]),
    );
  }
  return url === "https://aviationweather.gov/data/cache/sigmets.cache.xml.gz"
    ? new Response(
        sigmetXml([
          { series: "1", hazard: "TURB" },
          { series: "2", hazard: "ICE", area: EAST },
          { series: "3", hazard: "TS", area: soon, endsIn: 0.1 },
        ]),
      )
    : new Response("", { status: 404 });
};

export default fetcher;
