/** A server with a shapefile, for the tests in the browser. Like some others, it has a page for all else. */
import { writeShapefile } from "@shapefile-ts/parser";
import type { Plugin } from "vitest/config";

import { largeRecords } from "./large-records.ts";

const { files } = writeShapefile({
  records: [{ shape: { type: "point", x: 0, y: 0 }, attributes: { NAME: "Null" } }],
});
const { files: large } = writeShapefile({ records: largeRecords() }, { qix: true });
const FOUND: Readonly<Record<string, Uint8Array | undefined>> = {
  "/towns.shp": files.shp,
  "/towns.dbf": files.dbf,
  "/large.shp": large.shp,
  "/large.shx": large.shx,
  "/large.qix": large.qix,
  "/large.dbf": large.dbf,
};

export function fakeShapefiles(): Plugin {
  return {
    name: "fake-shapefiles",
    configureServer(server) {
      server.middlewares.use("/fake-shapefiles", (request, response) => {
        const found = FOUND[request.url ?? ""];
        response.setHeader("Content-Type", found ? "application/octet-stream" : "text/html");
        const [, from = 0, to = 0] =
          /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? "")?.map(Number) ?? [];
        if (found === undefined || request.headers.range === undefined) {
          response.end(found ?? "<!doctype html>");
          return;
        }
        response.statusCode = from < found.length ? 206 : 416;
        const last = Math.min(to, found.length - 1);
        response.setHeader("Content-Range", `bytes ${from}-${last}/${found.length}`);
        response.end(found.subarray(from, last + 1));
      });
    },
  };
}
