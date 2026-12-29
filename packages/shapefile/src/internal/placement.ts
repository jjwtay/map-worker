/** Finds out from the `.prj` where the positions of a file are. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { type Crs, parseWkt, type Project, readCrs, type WktNode } from "@shapefile-ts/parser";
import { fromDegrees, projectionOf, WEB_MERCATOR } from "@map-worker/features/drawing";

export interface Placement {
  /** Makes degrees of the positions. Without it, they are in degrees already. */
  readonly project?: Project;
  /** Makes a box in degrees one of the file. */
  readonly toFile?: (box: BoundingBox) => BoundingBox;
  /** Why the shapes can be somewhat beside their place. */
  readonly warning?: string;
}

/** Those whose degrees differ from WGS 84 by a meter or two, by their names in `.prj` files. */
const LIKE_WGS_84 =
  /wgs[ _]*(?:19)?84|nad[ _]*(?:19)?83|north[ _]american[ _](?:datum[ _])?(?:of[ _])?1983|etrs[ _]*(?:19)?89|gda[ _]*(?:19)?(?:94|2020)|sirgas|nzgd[ _]*2000/i;

/** Where the longitudes begin. That is not always at Greenwich. */
function meridianOf(nodes: readonly WktNode[]): number {
  for (const { keyword, values } of nodes) {
    if (/^(?:PRIMEM|PRIMEMERIDIAN)$/i.test(keyword)) {
      return Number(values[1] ?? 0);
    }
    const inner = meridianOf(values.filter((value) => typeof value === "object"));
    if (inner !== 0) {
      return inner;
    }
  }
  return 0;
}

function read(prj: string): { readonly crs: Crs; readonly meridian: number } {
  try {
    return { crs: readCrs(prj), meridian: meridianOf(parseWkt(prj)) };
  } catch (error) {
    throw new Error("The .prj cannot be read, so it is not known where the shapes are", {
      cause: error,
    });
  }
}

/**
 * Tells how to get the degrees of WGS 84.
 *
 * @throws Error with a message for people when that is not possible here. Shapes are never drawn in
 * the wrong place.
 */
export function placementOf(prj: string | undefined): Placement {
  if (prj === undefined) {
    return {};
  }
  const { crs, meridian } = read(prj);
  if (crs.epsg === 3857) {
    const projection = projectionOf(WEB_MERCATOR);
    return {
      project: (x, y) => [projection.longitude(x), projection.latitude(y)],
      toFile: (box) => fromDegrees(projection, box, 0),
    };
  }
  if (!crs.isDegrees || meridian !== 0) {
    throw new Error(
      `The coordinate system of the file, "${crs.name}", is not possible here. It has to be in degrees from Greenwich, or in web mercator`,
    );
  }
  return LIKE_WGS_84.test(crs.name)
    ? {}
    : {
        warning: `The file is in "${crs.name}", and is drawn as if that were WGS 84. The shapes can be 100 meters or more beside their place`,
      };
}
