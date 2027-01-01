/** Says what is at a pixel: asks the plugins, and does not look into what they say. */
import type { InfoAnswer, InfoJob, RequestContext } from "../../protocol-types.js";
import type { FeatureInfoAnswer } from "../../types.js";
import { MapWorkerError } from "../error.js";
import { askLayers } from "./ask-layers.js";
import { findLayers, type LayerPart } from "./layer-part.js";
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

export async function featureInfo(
  registry: Registry,
  request: InfoJob,
  offered: Offered,
  context: RequestContext,
): Promise<InfoAnswer> {
  const { infoFormat, i, j, featureCount = 1 } = request;
  if (request.plugin !== undefined && !offered.has(request.plugin)) {
    throw new MapWorkerError("Closed", "The plugin or its layers were removed");
  }
  const layers = layersToAsk(registry, request, offered);
  if (context.onLayerError === "fail") {
    for (const layer of layers) {
      checkFormat(layer, infoFormat);
    }
  }
  const ask = async (
    found: LayerPart,
    signal: AbortSignal,
  ): Promise<FeatureInfoAnswer<unknown> | undefined> => {
    checkFormat(found, infoFormat);
    const { plugin, part } = found;
    const content: unknown = await plugin.featureInfo?.(
      { ...part, infoFormat, i, j, featureCount },
      signal,
    );
    return content === undefined ? undefined : { layer: part.layer, infoFormat, content };
  };
  return askLayers(layers, { ask, what: "be queried" }, context);
}
