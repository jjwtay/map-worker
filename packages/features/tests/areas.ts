/** Makes reports that are areas, for tests. */
import type { FeatureGeometry } from "@map-worker/core/plugin";
import { type AreaReport, labelPlace } from "@map-worker/features/drawing";

export interface TestArea {
  readonly id?: string;
  readonly text?: string;
  readonly dashes?: readonly number[];
  readonly startsAt?: number;
  readonly endsAt?: number;
  /** Longitudes and latitudes. */
  readonly area?: readonly (readonly [number, number])[];
}

const SQUARE = [
  [-10, -10],
  [10, -10],
  [10, 10],
  [-10, 10],
  [-10, -10],
] as const;

/** A square of 20 degrees around 0, unless there is an `area`. */
export function areaOf({
  id = "1",
  text = "FLOOD",
  dashes = [],
  area = SQUARE,
  ...times
}: TestArea = {}): AreaReport {
  const geometry: FeatureGeometry = { type: "Polygon", coordinates: [area] };
  return {
    id,
    geometry,
    properties: { name: id, text },
    style: { color: "#ff0000", width: 2, dashes, fillOpacity: 0.2, text },
    label: labelPlace(geometry),
    ...times,
  };
}
