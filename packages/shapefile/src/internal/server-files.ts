/** Finds the files of a shapefile that is on a server, beside each other. */
import type { Web } from "@map-worker/toolkit/loading";

import { Downloads } from "./downloads.js";
import {
  type Files,
  type FindOptions,
  present,
  type ShapeFiles,
  type TableFiles,
} from "./file-types.js";

/** A `.shp` on a server that is not larger than this is loaded whole, with one request. */
const FIRST_BYTES = 1_000_000;
/** The same for an index. All of it is needed sooner or later, and most are smaller. */
const INDEX_BYTES = 8_000_000;
/** The same for the table of a large `.shp`. This is enough for all of its fields. */
const TABLE_BYTES = 65_536;

/** The address of the file with another extension, in upper case when that of the `.shp` is. */
function besides(url: string, extension: string): string {
  const address = new URL(url);
  const isUpper = address.pathname.endsWith("P");
  address.pathname = address.pathname.replace(
    /\.shp$/i,
    `.${isUpper ? extension.toUpperCase() : extension}`,
  );
  return address.href;
}

/**
 * Opens a `.shp` on a server. A large one is read in parts, when the server has parts and there is a
 * `.shx`. Without that, all of it would have to be read to find the first shape.
 */
export async function fromServer(url: string, web: Web, options: FindOptions): Promise<Files> {
  // When one of them fails, the others are not needed any more.
  const own = new AbortController();
  const loader = new Downloads(web, options, AbortSignal.any([options.signal, own.signal]));
  const beside = (extension: string): string => besides(url, extension);
  try {
    const [start, shx, qix, prj] = await Promise.all([
      loader.open(url, FIRST_BYTES, true),
      loader.open(beside("shx"), INDEX_BYTES),
      loader.open(beside("qix"), INDEX_BYTES),
      loader.whole(beside("prj"), false),
    ]);
    if (typeof start === "function" && shx !== undefined) {
      const sbn = qix === undefined ? await loader.open(beside("sbn"), INDEX_BYTES) : undefined;
      return {
        shapes: present<ShapeFiles>({ shp: start, shx, qix, sbn, prj }),
        isWhole: false,
        table: async () => {
          const [dbf, cpg] = await Promise.all([
            loader.open(beside("dbf"), TABLE_BYTES),
            loader.whole(beside("cpg"), false),
          ]);
          return present<TableFiles>({ dbf, cpg });
        },
      };
    }
    const [shp, dbf, cpg] = await Promise.all([
      typeof start === "function" ? loader.whole(url, true) : start,
      loader.whole(beside("dbf"), false),
      loader.whole(beside("cpg"), false),
    ]);
    return {
      shapes: present<ShapeFiles>({ shp: shp ?? new Uint8Array(0), prj }),
      isWhole: true,
      table: async () => present<TableFiles>({ dbf, cpg }),
    };
  } catch (error) {
    own.abort();
    throw error;
  }
}
