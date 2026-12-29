/** Calls a plugin about one of its layers, for a request with a limit. */
import type { RequestContext } from "../../protocol-types.js";
import { asWorkerError, MapWorkerError } from "../error.js";
import { Limit } from "./limit.js";

/** An error for what a plugin threw, about its layer unless it says another. */
export function failure(error: unknown, layer: string, what: string): MapWorkerError {
  const {
    code,
    message,
    layer: about = layer,
  } = asWorkerError(error, "PluginFailed", `${what} of "${layer}" failed`);
  return new MapWorkerError(code, message, about);
}

/**
 * Waits for a plugin until the limit of the request, and stops the plugin then.
 *
 * @param what - What of the layer it is about, for errors.
 */
export async function wait<T>(
  layer: string,
  what: string,
  { signal, deadline }: RequestContext,
  start: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const limit = new Limit(signal, deadline);
  const abort = new AbortController();
  const started = async (): Promise<T> => start(abort.signal);
  try {
    signal.throwIfAborted();
    return await limit.race(started());
  } catch (error) {
    if (limit.isReached) {
      abort.abort(error);
    }
    throw failure(error, layer, what);
  } finally {
    limit.end();
  }
}
