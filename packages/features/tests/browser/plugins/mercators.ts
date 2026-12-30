import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/features";

/** As the module of an application, with systems that proj4 has to be told about. */
const DEFINITIONS: Readonly<Record<string, string>> = {
  // World Mercator, on the ellipsoid.
  "EPSG:3395": "+proj=merc +lon_0=0 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
  // The Pacific in the middle, at 150 degrees east.
  "EPSG:3832": "+proj=merc +lon_0=150 +k=1 +x_0=0 +y_0=0 +datum=WGS84 +units=m +no_defs",
};

export const crs = Object.keys(DEFINITIONS);

const projections: Projections = (name) => {
  const definition = DEFINITIONS[name];
  return definition === undefined ? undefined : new Proj4Projection(definition);
};

export default projections;
