/** Regions: what is only loaded and drawn while its area is on the map, and large enough there. */
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type DrawingView,
  fromDegrees,
  partsAlong,
  projectionOf,
  resolutionOf,
  toDegrees,
} from "@map-worker/toolkit/drawing";

import type { KmlFeature } from "./overlay.js";

export interface Region {
  /** In degrees. The east is more than 180 for one that goes over the antimeridian. */
  readonly area: BoundingBox;
  /** The size from which it is active, in pixels of the page. */
  readonly least: number;
  /** The size from which it is not active any more. */
  readonly most: number;
}

/** What an image shows. */
export interface View {
  /** Its box in degrees. */
  readonly bbox: BoundingBox;
  /** Whether a region has the right size, wherever it is. */
  readonly fits: (region: Region) => boolean;
}

/** Rounding must not give two images beside each other different answers. */
const TOLERANCE = 1 + 1e-6;

/** The region of a feature. One that does not say where it is counts as none. */
export function regionOf({ Region: region }: KmlFeature): Region | undefined {
  if (region === undefined) {
    return undefined;
  }
  const extent = "AbstractExtentGroup" in region ? region.AbstractExtentGroup : undefined;
  const box =
    "LatLonAltBox" in region
      ? region.LatLonAltBox
      : extent?.kind === "LatLonAltBox" || extent?.kind === "LatLonBox"
        ? extent
        : undefined;
  if (box === undefined) {
    return undefined;
  }
  const { north = 90, south = -90, east = 180, west = -180 } = box;
  const { minLodPixels: least = 0, maxLodPixels: most = -1 } = region.Lod ?? {};
  return {
    area: [west, Math.max(south, -90), east < west ? east + 360 : east, Math.min(north, 90)],
    least,
    most: most < 0 ? Infinity : most,
  };
}

/** The box of a region on a map. One that goes over the antimeridian is on both sides of it. */
export function boxOfRegion({ area }: Region): BoundingBox {
  const [west, south, east, north] = area;
  return west < -180 || east > 180 ? [-180, south, 180, north] : area;
}

/** Whether any of a region is in a box. */
export function isIn({ area }: Region, box: BoundingBox): boolean {
  const [west, south, east, north] = area;
  return (
    south < box[3] &&
    north > box[1] &&
    [-360, 0, 360].some((turn) => west + turn < box[2] && east + turn > box[0])
  );
}

/** Makes the function that gives how large a box of degrees is in an image, in square pixels of the page. */
function areaIn(image: DrawingView): (box: BoundingBox) => number {
  const [projection, resolution] = [projectionOf(image), resolutionOf(image)];
  if (projection.edge === undefined) {
    return (box) => {
      const [west, south, east, north] = fromDegrees(projection, box, 0);
      return ((east - west) * (north - south)) / resolution ** 2;
    };
  }
  // Only what is on the map counts. Otherwise, all links beyond its edge would be loaded.
  const partsOf = partsAlong(image);
  return ([west, south, east, north]) => {
    const ring = [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ];
    return partsOf(ring, { isRing: true })
      .map((part) => {
        const [x, y] = [part.map(([at]) => at), part.map(([, at]) => at)];
        return (Math.max(...x) - Math.min(...x)) * (Math.max(...y) - Math.min(...y));
      })
      .reduce((sum, area) => sum + area / image.pixelRatio ** 2, 0);
  };
}

export function viewOf(image: DrawingView): View {
  const areaOf = areaIn(image);
  return {
    bbox: toDegrees(projectionOf(image), image.bbox, 0),
    fits: ({ area, least, most }) => {
      // KML has the root of the area, so that a long one counts as a square.
      const size = Math.sqrt(areaOf(area));
      return size * TOLERANCE >= least && size * TOLERANCE < most;
    },
  };
}
