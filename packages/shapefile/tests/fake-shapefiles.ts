/** A server with a shapefile, for the tests in the browser. Like some others, it has a page for all else. */
import { writeShapefile } from "@shapefile-ts/parser";
import type { Plugin } from "vitest/config";

const { files } = writeShapefile({
  records: [{ shape: { type: "point", x: 0, y: 0 }, attributes: { NAME: "Null" } }],
});
const FOUND: Readonly<Record<string, Uint8Array | undefined>> = {
  "/towns.shp": files.shp,
  "/towns.dbf": files.dbf,
};

export function fakeShapefiles(): Plugin {
  return {
    name: "fake-shapefiles",
    configureServer(server) {
      server.middlewares.use("/fake-shapefiles", (request, response) => {
        const found = FOUND[request.url ?? ""];
        response.setHeader("Content-Type", found ? "application/octet-stream" : "text/html");
        response.end(found ?? "<!doctype html>");
      });
    },
  };
}
