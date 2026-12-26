/** The protocols, and which layers each of them has. */
import type { RequestContext, ServerHost, ServerPlugin } from "../../protocol-types.js";
import { asWorkerError, MapWorkerError, toData } from "../error.js";
import type { ProtocolCall, ServerEvent } from "../messages.js";
import { featureInfo } from "./feature-info.js";
import { loadProtocol } from "./load-plugin.js";
import type { MapServer } from "./map-server.js";
import type { Registry } from "./registry.js";

interface Entry {
  readonly server: ServerPlugin;
  readonly offered: Map<number, unknown>;
}

export class Protocols {
  readonly #registry: Registry;
  readonly #maps: MapServer;
  readonly #post: (event: ServerEvent) => void;
  readonly #entries = new Map<number, Entry>();

  constructor(registry: Registry, maps: MapServer, post: (event: ServerEvent) => void) {
    this.#registry = registry;
    this.#maps = maps;
    this.#post = post;
  }

  async handle(call: ProtocolCall, signal: AbortSignal): Promise<unknown> {
    if (call.kind === "addProtocol") {
      const { protocol, url, options } = call;
      // By the number of a plugin, the details of its layers.
      const offered = new Map<number, unknown>();
      const server = await loadProtocol(url, this.#hostOf(protocol, offered), options);
      this.#entries.set(protocol, { server, offered });
      return undefined;
    }
    const entry = this.#entries.get(call.protocol);
    if (entry === undefined) {
      throw new MapWorkerError("Closed", "There is no such protocol");
    }
    switch (call.kind) {
      case "addLayers":
        // Throws when the plugin was removed.
        this.#registry.get(call.plugin);
        entry.offered.set(call.plugin, call.details);
        this.#tell(entry);
        return undefined;
      case "removeLayers":
        if (entry.offered.delete(call.plugin)) {
          this.#tell(entry);
        }
        return undefined;
      case "protocolRequest": {
        const { request, deadline, onLayerError } = call;
        return entry.server.onRequest(request, { signal, deadline, onLayerError });
      }
    }
  }

  /** Tells the protocols that have the layers of a plugin that it has others now, or is gone. */
  pluginChanged(plugin: number): void {
    const isGone = this.#registry.plugin(plugin) === undefined;
    for (const entry of this.#entries.values()) {
      if (entry.offered.has(plugin)) {
        if (isGone) {
          entry.offered.delete(plugin);
        }
        this.#tell(entry);
      }
    }
  }

  /** A protocol that fails does not keep the others from working. */
  #tell({ server }: Entry): void {
    try {
      server.onLayersChanged?.();
    } catch (error) {
      const failure = asWorkerError(error, "PluginFailed", "A protocol failed on its new layers");
      this.#post({ kind: "failure", error: toData(failure) });
    }
  }

  #hostOf(protocol: number, offered: ReadonlyMap<number, unknown>): ServerHost {
    return {
      layers: () =>
        [...offered].map(([plugin, details]) => ({
          plugin,
          layers: this.#registry.layers(plugin),
          infoFormats: this.#registry.plugin(plugin)?.infoFormats ?? [],
          details,
        })),
      draw: async (options, context: RequestContext) => this.#maps.draw(options, offered, context),
      featureInfo: async (job, context) => featureInfo(this.#registry, job, offered, context),
      send: (message) => this.#post({ kind: "protocolMessage", protocol, message }),
    };
  }
}
