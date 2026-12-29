import type { AixmFetcher } from "@map-worker/aixm";

import { messageOf, navaid } from "../../aixm-xml.ts";

/** Gets what is on other sites in its own way. */
const fetcher: AixmFetcher = async (url) =>
  url.endsWith("/there.xml")
    ? new Response(messageOf(navaid(1, "FAR", [0, 0])))
    : new Response("", { status: 404 });

export default fetcher;
