/** Asks the plugin of a layer for its legend, for one protocol. */
import type { LegendEntry, LegendRequest } from "../../plugin-types.js";
import type { LegendAnswer, LegendPart, RequestContext } from "../../protocol-types.js";
import { MapWorkerError } from "../error.js";
import { wait } from "./plugin-call.js";
import type { Offered, Registry } from "./registry.js";

/** A copy, since the plugin keeps its own. */
async function partOf({ title, image }: LegendEntry, layer: string): Promise<LegendPart> {
  if (!(image instanceof ImageBitmap || image instanceof OffscreenCanvas)) {
    const message = `The legend of "${layer}" has an entry without an image`;
    throw new MapWorkerError("PluginFailed", message, layer);
  }
  return { ...(title !== undefined && { title }), image: await createImageBitmap(image) };
}

/** Gives no entries for a layer whose plugin has no legends. */
export async function legend(
  registry: Registry,
  request: LegendRequest,
  offered: Offered,
  context: RequestContext,
): Promise<LegendAnswer> {
  const { layer, style = "" } = request;
  const { plugin } = registry.styled(layer, style, offered);
  const entries = await wait(layer, "The legend", context, async (signal) => {
    const given = (await plugin.legend?.(request, signal)) ?? [];
    return Promise.all(given.map((entry) => partOf(entry, layer)));
  });
  return { entries };
}
