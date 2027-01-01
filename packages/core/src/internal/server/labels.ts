/** Asks the plugins of a map for its texts, for one protocol. */
import type { LabelAnswer, RequestContext } from "../../protocol-types.js";
import type { DrawOptions } from "../../types.js";
import { askLayers } from "./ask-layers.js";
import { findLayers } from "./layer-part.js";
import type { Offered, Registry } from "./registry.js";

/** Gives no texts for a layer whose plugin has none. */
export async function labels(
  registry: Registry,
  request: DrawOptions,
  offered: Offered,
  context: RequestContext,
): Promise<LabelAnswer> {
  const { answers, failed } = await askLayers(
    findLayers(registry, request, offered),
    {
      ask: async ({ plugin, part }, signal) => {
        const given = (await plugin.labels?.(part, signal)) ?? [];
        return given.map((label) => ({ ...label, layer: part.layer }));
      },
      what: "give its texts",
    },
    context,
  );
  return { labels: answers.flat(), failed };
}
