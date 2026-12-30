import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/shapefile";

import { polar, sinusoidal } from "../../projections.ts";

/** As the module of an application, with the map of the north pole. */
export const crs = ["EPSG:5041"];

/** The text of a file has formulas in place of proj4. */
const projections: Projections = (definition) =>
  crs.includes(definition)
    ? new Proj4Projection(definition)
    : definition.includes("Sinusoidal")
      ? sinusoidal
      : definition.includes("Polar")
        ? polar
        : undefined;

export default projections;
