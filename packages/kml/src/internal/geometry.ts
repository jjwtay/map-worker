/** Splits a geometry into shapes that have one look each. */
import type { toGeoJson } from "@kml-ts/geojson";
import type { BoundingBox, FeatureGeometry } from "@map-worker/core/plugin";

import type { ShapeKind } from "./looks.js";

/** A geometry of GeoJSON, also a collection of several. */
export type Geometry = NonNullable<ReturnType<typeof toGeoJson>["features"][number]["geometry"]>;

export interface KmlShape {
  readonly kind: ShapeKind;
  readonly geometry: FeatureGeometry;
}

const KINDS: Readonly<Record<FeatureGeometry["type"], ShapeKind>> = {
  Point: "point",
  MultiPoint: "point",
  LineString: "line",
  MultiLineString: "line",
  Polygon: "area",
  MultiPolygon: "area",
};

/** Areas come first, so that lines and points of the same placemark are on top of them. */
const ORDER: readonly ShapeKind[] = ["area", "line", "point"];

/** Whether there is anything in the coordinates: a geometry can have no parts. */
function hasPosition(coordinates: unknown): boolean {
  return Array.isArray(coordinates) ? coordinates.some(hasPosition) : true;
}

/** The shapes of a geometry. All of them are somewhere. */
export function shapesOf(geometry: Geometry | null): readonly KmlShape[] {
  if (geometry === null) {
    return [];
  }
  if (geometry.type === "GeometryCollection") {
    return geometry.geometries
      .flatMap(shapesOf)
      .toSorted((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  }
  return hasPosition(geometry.coordinates) ? [{ kind: KINDS[geometry.type], geometry }] : [];
}

/** The box around both. */
export function union(
  a: BoundingBox | undefined,
  b: BoundingBox | undefined,
): BoundingBox | undefined {
  return a === undefined || b === undefined
    ? (a ?? b)
    : [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}
