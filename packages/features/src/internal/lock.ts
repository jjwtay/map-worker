/** The features that are saved under a name belong to one worker at a time, in all tabs. */

/** How long to wait for the worker of a page that was just closed, in milliseconds. */
const PATIENCE = 1000;

/**
 * Takes the features that are saved under a name.
 *
 * @returns What gives them free again. The end of the worker or page does so too.
 */
export async function lock(name: string): Promise<() => void> {
  // It is not there on a page that is not secure, whatever the types say.
  const { locks } = navigator as { readonly locks?: LockManager };
  if (locks === undefined) {
    throw new Error("saving features needs a page with HTTPS, or on localhost");
  }
  return new Promise((resolve, reject) => {
    const hold = async (): Promise<void> => new Promise((release) => resolve(release));
    locks
      .request(databaseName(name), { signal: AbortSignal.timeout(PATIENCE) }, hold)
      .catch(() =>
        reject(new Error(`the saved features "${name}" are in use, such as in another tab`)),
      );
  });
}

/** The name of the database for a name of the application. */
export function databaseName(name: string): string {
  return `map-worker-features:${name}`;
}
