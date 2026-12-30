import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/kml";

/** As the module of an application, with the map of the north pole, and a conic one of the USA. */
export const crs = ["EPSG:5041", "EPSG:5070"];

const projections: Projections = (definition) => new Proj4Projection(definition);

export default projections;
