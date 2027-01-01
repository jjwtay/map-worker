/** Finds out from the `.prj` where the positions of a file are. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { type Crs, parseWkt, type Project, readCrs, type WktNode } from "@shapefile-ts/parser";
import type { MapProjection, Projections } from "@map-worker/toolkit";
import {
  type Projection,
  projectionFrom,
  projectionOf,
  WEB_MERCATOR,
} from "@map-worker/toolkit/drawing";

import { Conversion, type FileArea } from "./conversion.js";

export interface Placement {
  /** Makes degrees of the positions. Without it, they are in degrees already. */
  readonly project?: Project;
  /** Says where the file is from the box that it states. Without it, that is in degrees already. */
  readonly within?: (file: BoundingBox | undefined) => FileArea;
  /** Whether the application converts it, from a system in which shapes can cross 180 degrees. */
  readonly isConverted?: true;
  /** Whether there was a position that could not be converted, so far. */
  readonly hasFailed?: () => boolean;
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
 * The projection of a file. It has no edge, since a file can have places that a map in the same system
 * does not show.
 */
function projectionOfFile(given: MapProjection): Projection {
  // An application can also give what is no projection, which is an error.
  projectionFrom(given);
  const { worldWidth, metersPerUnit } = given;
  return projectionFrom({
    worldWidth,
    ...(metersPerUnit !== undefined && { metersPerUnit }),
    project: (place) => given.project(place),
    unproject: (point) => given.unproject(point),
  });
}

/** Asks the function of the application. */
function askFor(
  prj: string,
  name: string,
  projections: Projections | undefined,
): Projection | undefined {
  try {
    const found = projections?.(prj);
    return found && projectionOfFile(found);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`The projections failed for the coordinate system "${name}": ${reason}`, {
      cause: error,
    });
  }
}

function fromWebMercator(): Placement {
  const { unproject, projectBox, unprojectBox } = projectionOf({ crs: WEB_MERCATOR });
  return {
    project: (x, y) => {
      const [longitude = NaN, latitude = NaN] = unproject(x, y) ?? [];
      return [longitude, latitude];
    },
    within: (file) => ({
      ...(file !== undefined && { bbox: unprojectBox(file) }),
      toFile: projectBox,
    }),
  };
}

/**
 * Tells how to get the degrees of WGS 84.
 *
 * @param projections - The function of the application, for systems that are not known here.
 * @throws Error with a message for people when that is not possible. Shapes are never drawn in the
 * wrong place.
 */
export function placementOf(prj: string | undefined, projections?: Projections): Placement {
  if (prj === undefined) {
    return {};
  }
  const { crs, meridian } = read(prj);
  if (crs.epsg === 3857) {
    return fromWebMercator();
  }
  const isUsual = crs.isDegrees && meridian === 0;
  if (isUsual && LIKE_WGS_84.test(crs.name)) {
    return {};
  }
  const found = askFor(prj, crs.name, projections);
  if (found !== undefined) {
    const conversion = new Conversion(found);
    return {
      project: conversion.project,
      within: (file) => conversion.within(file),
      isConverted: true,
      hasFailed: () => conversion.hasFailed,
    };
  }
  if (!isUsual) {
    throw new Error(
      `The coordinate system of the file, "${crs.name}", needs the projections of the application. Without them, a file has to be in degrees from Greenwich, or in web mercator`,
    );
  }
  return {
    warning: `The file is in "${crs.name}", and is drawn as if that were WGS 84. The shapes can be 100 meters or more beside their place`,
  };
}
