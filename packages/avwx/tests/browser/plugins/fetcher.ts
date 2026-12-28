import type { AvwxFetcher } from "@map-worker/avwx";

import { sigmetXml } from "../../sigmet-xml.ts";

const EAST = [
  [170, -10],
  [-170, -10],
  [-170, 10],
  [170, 10],
  [170, -10],
] as const;

/** Answers without the network: a square, a SIGMET over the antimeridian, and one that ends soon. */
const fetcher: AvwxFetcher = async (url) => {
  const soon = [
    [40, -10],
    [60, -10],
    [60, 10],
    [40, 10],
    [40, -10],
  ] as const;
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
