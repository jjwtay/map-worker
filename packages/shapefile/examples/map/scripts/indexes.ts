/** Writes the indexes of the files of Natural Earth into `public/`. It downloads 33 MB. */
import { writeFile } from "node:fs/promises";
import { gzipSync } from "node:zlib";

import { writeQix } from "@shapefile-ts/parser";

import { INDEXED, nameOf } from "../files.ts";

for (const url of INDEXED) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered with the status ${response.status}`);
  }
  const index = gzipSync(writeQix(await response.arrayBuffer()), { level: 9 });
  // Not .gz: some servers would say that it is a compressed answer, and browsers unpack those.
  await writeFile(new URL(`../public/${nameOf(url)}.index`, import.meta.url), index);
  console.log(`${nameOf(url)}: ${index.length} bytes`);
}
