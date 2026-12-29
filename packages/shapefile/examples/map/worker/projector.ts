/** Converts files that are neither in degrees nor in web mercator. */
import type { ShapefileProjector } from "@map-worker/shapefile";
import proj4 from "proj4";

const projector: ShapefileProjector = (prj) => proj4(prj, "EPSG:4326");

export default projector;
