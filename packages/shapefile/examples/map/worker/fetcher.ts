/** Loads the files from GitHub, and their indexes, which are not there, from this demo. */
import type { ShapefileFetcher } from "@map-worker/shapefile";

import { INDEXED, nameOf } from "../files.js";

/** Where `public/` is. The built file is beside what was in it. */
const PUBLIC = new URL(import.meta.env.DEV ? "../" : "./", import.meta.url);
const NAMES: ReadonlySet<string> = new Set(INDEXED.map(nameOf));

const fetcher: ShapefileFetcher = async (url, init) => {
  if (!url.endsWith(".qix")) {
    return fetch(url, init);
  }
  const name = nameOf(url);
  if (!NAMES.has(name)) {
    return new Response(null, { status: 404 });
  }
  const { ok, status, body } = await fetch(new URL(`${name}.index`, PUBLIC), {
    signal: init.signal,
  });
  return ok && body !== null
    ? new Response(body.pipeThrough(new DecompressionStream("gzip")))
    : new Response(null, { status });
};

export default fetcher;
