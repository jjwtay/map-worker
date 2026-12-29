/** The server in the worker: answers what the page asks, or gives it to a protocol. */
import type { PluginHost } from "../../plugin-types.js";
import type { OutdatedArea, PluginMessage } from "../../types.js";
import { asWorkerError, toData, MapWorkerError } from "../error.js";
import type { Call, ToClient, ToServer } from "../messages.js";
import { ImageStore } from "./image-store.js";
import { Later } from "./later.js";
import { loadPlugin } from "./load-plugin.js";
import { MapServer } from "./map-server.js";
import { Protocols } from "./protocols.js";
import { Registry } from "./registry.js";

/** What the server uses of the global scope of a worker. */
export interface ServerScope {
  readonly postMessage: (message: ToClient, transfer: Transferable[]) => void;
  readonly addEventListener: (
    type: "message",
    listener: (event: MessageEvent<ToServer>) => void,
  ) => void;
}

/** The images of an answer of a protocol, which are moved to the page and not copied. */
function imagesOf(value: unknown): ImageBitmap[] {
  if (value === null || typeof value !== "object") {
    return [];
  }
  const entries: readonly unknown[] =
    "entries" in value && Array.isArray(value.entries) ? value.entries : [];
  return [value, ...entries].flatMap((one) =>
    one !== null && typeof one === "object" && "image" in one && one.image instanceof ImageBitmap
      ? [one.image]
      : [],
  );
}

class Server {
  readonly #scope: ServerScope;
  readonly #registry = new Registry();
  readonly #store = new ImageStore((error) =>
    this.#post({ kind: "failure", error: toData(error) }),
  );
  readonly #maps = new MapServer(this.#registry, this.#store);
  readonly #later = new Later();
  readonly #protocols = new Protocols(this.#registry, this.#maps, this.#later, (event) =>
    this.#post(event),
  );
  readonly #running = new Map<number, AbortController>();

  constructor(scope: ServerScope) {
    this.#scope = scope;
  }

  receive(data: ToServer): void {
    switch (data.kind) {
      case "start":
        void this.#store.open(data.cache);
        this.#post({ kind: "ready" });
        break;
      case "abort":
        this.#running.get(data.id)?.abort();
        break;
      case "send":
        this.#deliver(data.plugin, data.message);
        break;
      default:
        void this.#answer(data.id, data);
    }
  }

  #post(message: ToClient, transfer: Transferable[] = []): void {
    this.#scope.postMessage(message, transfer);
  }

  async #answer(id: number, call: Call): Promise<void> {
    const abort = new AbortController();
    this.#running.set(id, abort);
    const handled = this.#handle(call, abort);
    // After the request has begun, so that it can join the image that is being drawn ahead.
    this.#later.pause();
    try {
      const value = await handled;
      // Throws when a plugin answers with something that cannot be copied.
      this.#post(
        { kind: "answer", id, value },
        call.kind === "protocolRequest" ? imagesOf(value) : [],
      );
    } catch (error) {
      const known = asWorkerError(error, "PluginFailed", "The plugin failed");
      this.#post({ kind: "error", id, error: toData(known) });
    } finally {
      this.#running.delete(id);
      this.#later.resume();
    }
  }

  async #handle(call: Call, abort: AbortController): Promise<unknown> {
    switch (call.kind) {
      case "addPlugin":
        return this.#add(call.plugin, call.url, call.options);
      case "removePlugin":
        return this.#remove(call.plugin);
      case "request": {
        const plugin = this.#registry.get(call.plugin);
        if (plugin.onRequest === undefined) {
          throw new MapWorkerError("PluginFailed", "The plugin does not answer requests");
        }
        // The server does not know the contract of a plugin, so it allows every message.
        return plugin.onRequest(call.message as PluginMessage & Record<string, unknown>);
      }
      default:
        return this.#protocols.handle(call, abort.signal);
    }
  }

  async #add(id: number, url: string, options: unknown): Promise<void> {
    const plugin = await loadPlugin(url, this.#hostOf(id), options);
    try {
      this.#changed(id, this.#registry.set(id, plugin));
    } catch (error) {
      plugin.dispose?.();
      throw asWorkerError(error, "PluginFailed", `The plugin ${url} has no layers to give`);
    }
  }

  #remove(id: number): void {
    const plugin = this.#registry.plugin(id);
    if (plugin !== undefined) {
      this.#changed(id, this.#registry.delete(id));
      plugin.dispose?.();
    }
  }

  /**
   * Says that images are not right any more, once nothing gives them any more.
   *
   * @param id - The plugin that says so, or whose layers have changed.
   */
  #invalidate(id: number, area: OutdatedArea): void {
    this.#maps.invalidate(area);
    // The plugin does not have the layer any more when it is about one that is gone.
    const plugin = this.#registry.owner(area.layer) ?? id;
    this.#post({ kind: "outdated", area, protocols: this.#protocols.having(plugin) });
  }

  /** @param gone - The layers and styles that there were before. */
  #changed(id: number, gone: readonly OutdatedArea[]): void {
    for (const area of gone) {
      this.#invalidate(id, area);
    }
    this.#protocols.pluginChanged(id);
  }

  #hostOf(id: number): PluginHost {
    return {
      invalidate: (area) => this.#invalidate(id, area),
      layersChanged: () => {
        const plugin = this.#registry.plugin(id);
        // While it is still loading, its layers have not been read yet.
        if (plugin !== undefined) {
          this.#changed(id, this.#registry.set(id, plugin));
        }
      },
      send: (message) => this.#post({ kind: "message", plugin: id, message }),
    };
  }

  /** Gives a message to one plugin, or to all. One that fails does not keep it from the others. */
  #deliver(id: number | undefined, message: PluginMessage): void {
    const one = id === undefined ? undefined : this.#registry.plugin(id);
    const plugins = id === undefined ? this.#registry.plugins() : one === undefined ? [] : [one];
    for (const plugin of plugins) {
      const deliver = async (): Promise<void> => plugin.onMessage?.(message);
      deliver().catch((error: unknown) => {
        const what = `A plugin failed on the message "${message.type}"`;
        this.#post({ kind: "failure", error: toData(asWorkerError(error, "PluginFailed", what)) });
      });
    }
  }
}

export function serve(scope: ServerScope): void {
  const server = new Server(scope);
  scope.addEventListener("message", ({ data }) => server.receive(data));
}
