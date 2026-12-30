import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/cap-alerts";

/** As the module of an application, with the map of the north pole. */
export const crs = ["EPSG:5041"];

const projections: Projections = (definition) => new Proj4Projection(definition);

export default projections;
