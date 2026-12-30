import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/kml";

/** As the module of an application, with the map of the north pole, and a conic one of the USA. */
export const crs = ["EPSG:5041", "EPSG:5070"];

const CONIC = "+proj=aea +lat_0=23 +lon_0=-96 +lat_1=29.5 +lat_2=45.5 +datum=WGS84";

const projections: Projections = (definition) =>
  new Proj4Projection(definition === "EPSG:5070" ? CONIC : definition);

export default projections;
