import type { ShapefileProjector } from "@map-worker/shapefile";

import { polar, sinusoidal } from "../../projections.ts";

/** As the module of an application, with formulas in place of proj4. */
const projector: ShapefileProjector = (prj) =>
  prj.includes("Sinusoidal") ? sinusoidal : prj.includes("Polar") ? polar : undefined;

export default projector;
