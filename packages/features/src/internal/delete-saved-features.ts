import { deleteSavedStore } from "@map-worker/toolkit/store";

/**
 * Deletes the features that were saved with the option `persist` of {@link features}. The next
 * plugin with that name begins with its `data` again.
 *
 * @param name - The name that `persist` had.
 * @throws Error when a worker still has them: remove its plugin or close it first.
 */
export async function deleteSavedFeatures(name: string): Promise<void> {
  await deleteSavedStore(name);
}
