/** Tests how features lie to one geometry, which is prepared once for all of them. */
import {
  type BoundingBox,
  type FeatureFilter,
  type FeatureGeometry,
  MapWorkerError,
} from "@map-worker/core/plugin";

import { overlaps } from "./box-index.js";
import { boxOfEdge, type Edges, edgesOf, isCrossedFrom, meet } from "./edges.js";
import { areNear, marginsOf } from "./sphere.js";
import { isInside, isWithin, type Prepared, prepareEdges } from "./within.js";
import { writeWkb } from "./wkb.js";

/** A geometry of a feature, and the box around it when it has any positions. */
export interface Placed {
  readonly wkb: Uint8Array;
  readonly box?: BoundingBox | undefined;
}

/** A condition on the geometry of a feature. */
export interface SpatialTest {
  readonly test: (feature: Placed) => boolean;
  /** What the box of each feature touches that fulfills it. Without it, any can. */
  readonly box?: BoundingBox;
}

type SpatialFilter = Extract<FeatureFilter, { readonly geometry: unknown }>;

/** Rules use the same geometries for each image. */
const prepared = new WeakMap<FeatureGeometry, Prepared>();

function prepare({ op, geometry }: SpatialFilter): Prepared {
  const found = prepared.get(geometry);
  if (found !== undefined) {
    return found;
  }
  try {
    const made = prepareEdges(edgesOf(writeWkb(geometry).wkb));
    prepared.set(geometry, made);
    return made;
  } catch (error) {
    throw error instanceof TypeError
      ? new MapWorkerError("InvalidFilter", `The geometry of "${op}" ${error.message}`)
      : error;
  }
}

/** Whether they have any position in common. */
function touches(feature: Edges, geometry: Prepared): boolean {
  // Without edges that meet, all of a line or ring is on the same side of the other shape.
  return (
    (geometry.isArea && feature.starts.some((start) => isInside(start, geometry))) ||
    feature.edges.some((edge) =>
      geometry.tree.some(boxOfEdge(edge), (other) => meet(edge, other)),
    ) ||
    (feature.isArea &&
      geometry.starts.some(
        (start) => feature.edges.filter((edge) => isCrossedFrom(start, edge)).length % 2 === 1,
      ))
  );
}

function intersects(geometry: Prepared): SpatialTest["test"] {
  const { box: around } = geometry.tree;
  return ({ wkb, box }) =>
    box !== undefined && overlaps(box, around) && touches(edgesOf(wkb), geometry);
}

/** Whether all of the first box is in the second one. */
function isBoxIn(a: BoundingBox, b: BoundingBox): boolean {
  return a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3];
}

function within(geometry: Prepared): SpatialTest {
  const { box: around } = geometry.tree;
  return {
    test: ({ wkb, box }) =>
      box !== undefined && isBoxIn(box, around) && isWithin(prepareEdges(edgesOf(wkb)), geometry),
    box: around,
  };
}

function contains(geometry: Prepared): SpatialTest {
  const { box: inner } = geometry.tree;
  const [west, south] = inner;
  return {
    test: ({ wkb, box }) =>
      box !== undefined &&
      geometry.edges.length > 0 &&
      isBoxIn(inner, box) &&
      isWithin(geometry, prepareEdges(edgesOf(wkb))),
    // The feature has all of the geometry in it, so also this corner. Few others do.
    box: [west, south, west, south],
  };
}

function dwithin(geometry: Prepared, meters: number): Required<SpatialTest> {
  const [west, south, east, north] = geometry.tree.box;
  const [longitude, latitude] = marginsOf(geometry.tree.box, meters);
  // Across the antimeridian it can be anywhere, as far as its box says.
  const isAcross = west - longitude < -180 || east + longitude > 180;
  const around: BoundingBox = [
    isAcross ? -Infinity : west - longitude,
    south - latitude,
    isAcross ? Infinity : east + longitude,
    north + latitude,
  ];
  const turns = isAcross && longitude !== Infinity ? [0, -360, 360] : [0];
  const test = ({ wkb, box }: Placed): boolean => {
    if (box === undefined || !overlaps(box, around)) {
      return false;
    }
    const feature = edgesOf(wkb);
    return (
      touches(feature, geometry) ||
      feature.edges.some((edge) => {
        const [left, bottom, right, top] = boxOfEdge(edge);
        return turns.some((turn) =>
          geometry.tree.some(
            [left + turn - longitude, bottom - latitude, right + turn + longitude, top + latitude],
            (other) => areNear(edge, other, meters),
          ),
        );
      })
    );
  };
  return { test, box: around };
}

/** Makes a test of a spatial condition. Gives `undefined` for one that there is not. */
export function spatialTestOf(filter: SpatialFilter): SpatialTest | undefined {
  switch (filter.op) {
    case "intersects": {
      const geometry = prepare(filter);
      return { test: intersects(geometry), box: geometry.tree.box };
    }
    case "disjoint": {
      const test = intersects(prepare(filter));
      return { test: (feature) => !test(feature) };
    }
    case "within":
      return within(prepare(filter));
    case "contains":
      return contains(prepare(filter));
    case "dwithin": {
      const { meters } = filter;
      if (!Number.isFinite(meters) || meters < 0) {
        const message = `The meters of "dwithin" have to be a number from 0, and not ${meters}`;
        throw new MapWorkerError("InvalidFilter", message);
      }
      const geometry = prepare(filter);
      return geometry.edges.length === 0
        ? { test: () => false, box: geometry.tree.box }
        : dwithin(geometry, meters);
    }
    default:
      return undefined;
  }
}
