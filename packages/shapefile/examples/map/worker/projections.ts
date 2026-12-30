/** Projections for files that are neither in degrees nor in web mercator. */
import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/shapefile";

const projections: Projections = (definition) => new Proj4Projection(definition);

export default projections;
