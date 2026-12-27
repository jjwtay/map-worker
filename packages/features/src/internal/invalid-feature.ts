import { MapWorkerError } from "@map-worker/core/plugin";

/** An error that says what is wrong with one feature. */
export function invalidFeature(layer: string, id: string, why: string): MapWorkerError {
  return new MapWorkerError("InvalidFeature", `The feature "${id}" of "${layer}" ${why}`, layer);
}
