import type { LayerPlugin, PluginHost } from "../../plugin-types.js";
import type { ServerHost, ServerPlugin } from "../../protocol-types.js";
import { asWorkerError } from "../error.js";
import { makeInstance } from "./make-instance.js";

/** Loads the module at `url`, and makes an instance of its plugin. */
export async function loadPlugin(
  url: string,
  host: PluginHost,
  options: unknown,
): Promise<LayerPlugin> {
  // That it is a plugin can only be seen when it is used.
  return (await load("plugin", url, host, options)) as LayerPlugin;
}

/** Loads the module at `url`, and makes an instance of its protocol. */
export async function loadProtocol(
  url: string,
  host: ServerHost,
  options: unknown,
): Promise<ServerPlugin> {
  // Likewise.
  return (await load("protocol", url, host, options)) as ServerPlugin;
}

async function load(what: string, url: string, host: object, options: unknown): Promise<unknown> {
  try {
    return await makeInstance(url, host, options);
  } catch (error) {
    throw asWorkerError(error, "PluginNotLoaded", `The ${what} ${url} could not be loaded`);
  }
}
