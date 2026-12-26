/** Says what is at a pixel: asks the plugins, and does not look into what they say. */
import type { InfoAnswer, InfoJob, RequestContext } from "../../protocol-types.js";
import type { FeatureInfoAnswer } from "../../types.js";
import { asWorkerError, toData, MapWorkerError } from "../error.js";
import { findLayers, type LayerPart } from "./layer-part.js";
import { Limit } from "./limit.js";
import type { Offered, Registry } from "./registry.js";

/** The layers to ask, the topmost first. */
function layersToAsk(registry: Registry, request: InfoJob, offered: Offered): readonly LayerPart[] {
  const { queryLayers, plugin: only } = request;
  // A plugin can be asked with the map that is shown, which has the layers of others too.
  const parts =
    only === undefined
      ? findLayers(registry, request, offered)
      : findLayers(registry, onlyOf(registry, request, only), offered);
  if (queryLayers === undefined) {
    return parts.filter(({ queryable }) => queryable).toReversed();
  }
  for (const name of queryLayers) {
    const found = parts.find(({ part }) => part.layer === name);
    if (found === undefined) {
      const whose = only === undefined ? "" : " that the plugin has";
      const message = `"${name}" is not a layer of the map${whose}`;
      throw new MapWorkerError("LayerNotDefined", message, name);
    }
    if (!found.queryable) {
      const message = `The layer "${name}" cannot be queried`;
      throw new MapWorkerError("LayerNotQueryable", message, name);
    }
  }
  return parts.filter(({ part }) => queryLayers.includes(part.layer)).toReversed();
}

/** The request with only the layers of one plugin, and their styles. */
function onlyOf(registry: Registry, request: InfoJob, plugin: number): InfoJob {
  const { layers, styles } = request;
  const own = layers.map((layer) => registry.owner(layer) === plugin);
  return {
    ...request,
    layers: layers.filter((_, index) => own[index]),
    ...(styles !== undefined && { styles: styles.filter((_, index) => own[index]) }),
  };
}

function checkFormat({ plugin, part: { layer } }: LayerPart, infoFormat: string): void {
  const { infoFormats = [] } = plugin;
  if (!infoFormats.includes(infoFormat)) {
    const message = `The layer "${layer}" answers in ${infoFormats.join(", ")}, and not "${infoFormat}"`;
    throw new MapWorkerError("InvalidFormat", message, layer);
  }
}

/** Asks one layer. Its plugin is aborted when the limit is reached before it has answered. */
async function ask(
  found: LayerPart,
  request: InfoJob,
  limit: Limit,
): Promise<FeatureInfoAnswer<unknown> | undefined> {
  const { plugin, part } = found;
  const { layer } = part;
  const { infoFormat, i, j, featureCount = 1 } = request;
  checkFormat(found, infoFormat);
  const abort = new AbortController();
  try {
    const asked = async (): Promise<unknown> =>
      plugin.featureInfo?.({ ...part, infoFormat, i, j, featureCount }, abort.signal);
    // Throws here for what cannot be sent, and not for the answers of all layers at once.
    const content = structuredClone(await limit.race(asked()));
    return content === undefined ? undefined : { layer, infoFormat, content };
  } catch (error) {
    if (limit.isReached) {
      abort.abort(error);
    }
    const { code, message } = asWorkerError(
      error,
      "PluginFailed",
      `The layer "${layer}" could not be queried`,
    );
    throw new MapWorkerError(code, message, layer);
  }
}

export async function featureInfo(
  registry: Registry,
  request: InfoJob,
  offered: Offered,
  { signal, deadline, onLayerError }: RequestContext,
): Promise<InfoAnswer> {
  if (request.plugin !== undefined && !offered.has(request.plugin)) {
    throw new MapWorkerError("Closed", "The plugin or its layers were removed");
  }
  const layers = layersToAsk(registry, request, offered);
  if (onLayerError === "fail") {
    for (const layer of layers) {
      checkFormat(layer, request.infoFormat);
    }
  }
  const limit = new Limit(signal, deadline);
  try {
    const asking = layers.map((layer) => ask(layer, request, limit));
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
          ? [toData(asWorkerError(result.reason, "PluginFailed", "Not queried"))]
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
