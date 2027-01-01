/** Asks several layers at the same time, for one request with a limit. */
import type { RequestContext } from "../../protocol-types.js";
import { asWorkerError, type ErrorData, MapWorkerError, toData } from "../error.js";
import type { LayerPart } from "./layer-part.js";
import { Limit } from "./limit.js";

/** What the layers have answered, in their order, and why others have not. */
export interface LayerAnswers<T> {
  readonly answers: readonly T[];
  readonly failed: readonly ErrorData[];
}

/** How to ask one of them. */
export interface LayerQuestion<T> {
  /** Gives `undefined` for a layer that has nothing to say. */
  readonly ask: (layer: LayerPart, signal: AbortSignal) => Promise<T | undefined>;
  /** What could not be done with a layer, such as "be queried", for errors. */
  readonly what: string;
}

/** Asks one layer. Its plugin is aborted when the limit is reached before it has answered. */
async function askLayer<T>(
  found: LayerPart,
  { ask, what }: LayerQuestion<T>,
  limit: Limit,
): Promise<T | undefined> {
  const { layer } = found.part;
  const abort = new AbortController();
  try {
    // Throws here for what cannot be sent, and not for the answers of all layers at once.
    return structuredClone(await limit.race(ask(found, abort.signal)));
  } catch (error) {
    if (limit.isReached) {
      abort.abort(error);
    }
    const message = `The layer "${layer}" could not ${what}`;
    const { code, message: reason } = asWorkerError(error, "PluginFailed", message);
    throw new MapWorkerError(code, reason, layer);
  }
}

/** Asks all of them. When one fails, `onLayerError` says whether the others still count. */
export async function askLayers<T>(
  layers: readonly LayerPart[],
  question: LayerQuestion<T>,
  { signal, deadline, onLayerError }: RequestContext,
): Promise<LayerAnswers<T>> {
  const limit = new Limit(signal, deadline);
  try {
    const asking = layers.map((layer) => askLayer(layer, question, limit));
    if (onLayerError === "fail") {
      const answers = await Promise.all(asking);
      return { answers: answers.filter((answer) => answer !== undefined), failed: [] };
    }
    const results = await Promise.allSettled(asking);
    return {
      answers: results.flatMap((result) =>
        result.status === "fulfilled" && result.value !== undefined ? [result.value] : [],
      ),
      failed: results.flatMap((result) =>
        result.status === "rejected"
          ? [toData(asWorkerError(result.reason, "PluginFailed", `Could not ${question.what}`))]
          : [],
      ),
    };
  } catch (error) {
    // The other layers are asked for nothing now.
    limit.reach(error);
    throw error;
  } finally {
    limit.end();
  }
}
