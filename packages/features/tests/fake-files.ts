/** A file with features, which the tests in the browser load. */
import type { Plugin } from "vitest/config";

const TOWN = {
  type: "Feature",
  geometry: { type: "Point", coordinates: [0, 0] },
  properties: { name: "Null" },
};

export function fakeFiles(): Plugin {
  return {
    name: "fake-files",
    configureServer(server) {
      server.middlewares.use("/fake-files", (request, response) => {
        response.statusCode = request.url === "/towns.geojson" ? 200 : 404;
        response.setHeader("Content-Type", "application/geo+json");
        response.end(JSON.stringify({ type: "FeatureCollection", features: [TOWN] }));
      });
    },
  };
}
