import type { FeatureGeometry } from "@map-worker/core/plugin";
import { Pace } from "@map-worker/toolkit/loading";
import { toFeature } from "@shapefile-ts/geojson";
import type { OpenShapefile } from "@shapefile-ts/parser";

function isGeometry(geometry: { readonly type: string } | null): geometry is FeatureGeometry {
  return geometry !== null && geometry.type !== "GeometryCollection";
}

/** The geometries of some records, by their numbers. One that has none is not there. */
export async function geometriesOf(
  file: OpenShapefile,
  numbers: readonly number[],
  signal: AbortSignal,
): Promise<ReadonlyMap<number, FeatureGeometry>> {
  const found = new Map<number, FeatureGeometry>();
  const pace = new Pace(signal);
  const withShape = numbers.filter((number) => number <= file.count);
  const records = file.records({ attributes: false, numbers: withShape, signal });
  for await (const { number, shape } of records) {
    const { geometry } = toFeature({ number, shape, attributes: {} });
    if (isGeometry(geometry)) {
      found.set(number, geometry);
    }
    if (pace.isTired()) {
      await pace.rest();
    }
  }
  return found;
}
