/** The protocols, and which layers each of them has. */
import type {
  OfferedLayers,
  RequestContext,
  ServerHost,
  ServerPlugin,
} from "../../protocol-types.js";
import { asWorkerError, errorFromData, MapWorkerError, toData } from "../error.js";
import type { ProtocolCall, ServerEvent } from "../messages.js";
import { featureInfo } from "./feature-info.js";
import { Features } from "./features.js";
import { labels } from "./labels.js";
import { legend } from "./legend.js";
import { loadProtocol } from "./load-plugin.js";
import type { Later } from "./later.js";
import type { MapServer } from "./map-server.js";
import type { Registry } from "./registry.js";

interface Entry {
  readonly server: ServerPlugin;
  readonly offered: Map<number, unknown>;
}

export class Protocols {
  readonly #registry: Registry;
  readonly #maps: MapServer;
  readonly #later: Later;
  readonly #post: (event: ServerEvent) => void;
  readonly #entries = new Map<number, Entry>();

  constructor(
    registry: Registry,
    maps: MapServer,
    later: Later,
    post: (event: ServerEvent) => void,
  ) {
    this.#registry = registry;
    this.#maps = maps;
    this.#later = later;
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
        this.#check(entry, call.plugin, call.details);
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

  /** The numbers of the protocols that have the layers of a plugin. */
  having(plugin: number): readonly number[] {
    return [...this.#entries].filter(([, { offered }]) => offered.has(plugin)).map(([id]) => id);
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

  /** Throws when the plugin was removed, or the protocol cannot have its layers. */
  #check({ server }: Entry, id: number, details: unknown): void {
    this.#registry.get(id);
    const refused = server.checkLayers?.(this.#layersOf(id, details));
    if (refused !== undefined) {
      throw errorFromData(refused);
    }
  }

  #layersOf(plugin: number, details: unknown): OfferedLayers {
    const features = this.#registry.plugin(plugin)?.features;
    return {
      plugin,
      layers: this.#registry.layers(plugin),
      infoFormats: this.#registry.plugin(plugin)?.infoFormats ?? [],
      ...(features !== undefined && { features: features.edit === undefined ? "read" : "edit" }),
      details,
    };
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
    const features = new Features(this.#registry, offered);
    return {
      layers: () => [...offered].map(([plugin, details]) => this.#layersOf(plugin, details)),
      draw: async (options, context: RequestContext) => this.#maps.draw(options, offered, context),
      drawLater: (maps) => this.#later.add(this.#maps.jobs(maps, offered, protocol)),
      featureInfo: async (job, context) => featureInfo(this.#registry, job, offered, context),
      labels: async (options, context) => labels(this.#registry, options, offered, context),
      legend: async (request, context) => legend(this.#registry, request, offered, context),
      describeFeatures: (layer) => features.describe(layer),
      queryFeatures: async (query, context) => features.query(query, context),
      countFeatures: async (selection, context) => features.count(selection, context),
      editFeatures: async (edits, context) => features.edit(edits, context),
      send: (message) => this.#post({ kind: "protocolMessage", protocol, message }),
    };
  }
}
