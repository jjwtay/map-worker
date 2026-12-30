import type { Projections } from "@map-worker/shapefile";

import { polar, sinusoidal } from "../../projections.ts";

/** As the module of an application, with formulas in place of proj4. */
const projections: Projections = (definition) =>
  definition.includes("Sinusoidal") ? sinusoidal : definition.includes("Polar") ? polar : undefined;

export default projections;
