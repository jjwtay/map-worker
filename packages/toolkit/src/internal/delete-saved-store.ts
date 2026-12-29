import { Database } from "./database.js";
import { lock } from "./lock.js";

/**
 * Deletes what a {@link SavedStore} saved. The next one with that name loads its layers again.
 *
 * @param name - The name that the store had.
 * @throws Error when a worker or tab still has it.
 */
export async function deleteSavedStore(name: string): Promise<void> {
  const release = await lock(name);
  try {
    await Database.delete(name);
  } finally {
    release();
  }
}
