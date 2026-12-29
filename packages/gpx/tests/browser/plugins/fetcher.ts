import type { GpxFetcher } from "@map-worker/gpx";

import { gpxOf, waypoint } from "../../gpx-xml.ts";

/** Gets what is on other sites in its own way. */
const fetcher: GpxFetcher = async (url) =>
  url.endsWith("/there.gpx")
    ? new Response(gpxOf(waypoint(0, 0, `<name>${url}</name>`)))
    : new Response("", { status: 404 });

export default fetcher;
