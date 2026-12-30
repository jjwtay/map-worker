import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/features";

/** As the module of an application: on the ellipsoid, and with the Pacific in the middle. */
export const crs = ["EPSG:3395", "EPSG:3832"];

const projections: Projections = (name) =>
  crs.includes(name) ? new Proj4Projection(name) : undefined;

export default projections;
