import type { Protocol } from "../protocol-types.js";
import type { AnyContract, OutdatedArea, PluginContract, PluginMessage } from "../types.js";
import { cacheConfig, type ImageCacheOptions } from "./cache-config.js";
import { Connection } from "./connection.js";
import { defaultWorker } from "./default-worker.js";
import { Emitter } from "./emitter.js";
import { errorFromData, MapWorkerError } from "./error.js";
import type { ServerEvent } from "./messages.js";
import { type OpenLink, openLink } from "./open-link.js";
import { pageUrl } from "./page-url.js";
import { type OpenHandle, openHandle, type PluginHandle } from "./plugin-handle.js";

/** The options of a {@link MapWorker}. */
export interface MapWorkerOptions {
  /**
   * A worker that runs `@map-worker/core/server`, for a setup in which that file is not found by
   * itself. It belongs to you: `close` does not end it.
   *
   * @defaultValue A new worker, which ends with `close`.
   */
  readonly worker?: Worker;
  /**
   * Where the finished images of all protocols are kept, or `false` to keep none.
   *
   * @defaultValue The cache of this package, with its defaults.
   */
  readonly cache?: ImageCacheOptions | false;
}

/** What to load with `addPlugin`. */
export interface AddPluginOptions<C extends PluginContract = AnyContract> {
  /**
   * The URL of the module of the plugin, whose default export is the plugin. It is relative to
   * the page. The module runs with the rights of the page, so only load one that you trust.
   */
  readonly url: string | URL;
  /** What the plugin gets as its options. It is copied to the worker. */
  readonly options?: C["options"];
}

/** The events of a {@link MapWorker}. */
export interface MapWorkerEvents {
  /** A message of any plugin. */
  readonly message: { readonly from: PluginHandle<AnyContract>; readonly message: PluginMessage };
  /** Images of this area are not right any more, in any protocol: ask for them again. */
  readonly outdated: OutdatedArea;
  /** A plugin failed outside of a request, or the worker had an error that nothing caught. */
  readonly error: MapWorkerError;
}

/** The half of a plugin on the main thread: adds the other half, and gives an API for it. */
export type ClientPlugin<T> = (worker: MapWorker) => T | Promise<T>;

/**
 * A map server in a web worker. Plugins draw its layers, and protocols ask for them.
 *
 * @example
 * ```ts
 * import { wms } from "@map-worker/wms";
 *
 * const worker = new MapWorker();
 * const districts = await worker.addPlugin({ url: "/plugins/districts.js" });
 * const client = await worker.addProtocol(wms());
 * await client.addLayers(districts);
 * ```
 */
export class MapWorker {
  readonly #connection: Connection;
  readonly #ownWorker: Worker | undefined;
  readonly #events = new Emitter<MapWorkerEvents>();
  readonly #plugins = new Map<number, OpenHandle<AnyContract>>();
  /** Also those that were removed, for which the worker has the right error. */
  readonly #numbers = new WeakMap<object, number>();
  readonly #links = new Map<number, OpenLink>();
  #nextNumber = 1;

  /**
   * @param options - How to start the worker, and where it keeps its images.
   * @throws Error when the browser has no `OffscreenCanvas`.
   */
  constructor(options: MapWorkerOptions = {}) {
    if (typeof OffscreenCanvas === "undefined") {
      throw new Error("@map-worker/core needs a browser with OffscreenCanvas");
    }
    const { worker } = options;
    const cache = cacheConfig(options.cache ?? {});
    const running = worker ?? defaultWorker();
    this.#ownWorker = worker === undefined ? running : undefined;
    this.#connection = new Connection(running, { cache }, (event) => this.#receive(event));
  }

  /**
   * Loads a plugin into the worker. Each call makes an instance of its own. Its layers are in no
   * protocol until they are added there.
   *
   * @param plugin - Where the plugin is, and its options.
   * @returns What to send messages to the plugin with, to add its layers with, and to remove it.
   * @throws {@link MapWorkerError} when it cannot be loaded, or has a layer whose name is taken.
   */
  async addPlugin<C extends PluginContract = AnyContract>({
    url,
    options,
  }: AddPluginOptions<C>): Promise<PluginHandle<C>> {
    const plugin = this.#newNumber();
    const forget = (): void => void this.#plugins.delete(plugin);
    const opened = openHandle<C>(this.#connection, plugin, forget);
    // Listeners to all plugins do not know the contract of each.
    this.#plugins.set(plugin, opened as unknown as OpenHandle<AnyContract>);
    this.#numbers.set(opened.handle, plugin);
    try {
      await this.#connection.call({ kind: "addPlugin", plugin, url: pageUrl(url), options });
    } catch (error) {
      forget();
      throw error;
    }
    return opened.handle;
  }

  /**
   * Loads a protocol into the worker, which has no layers at first. Only protocols that are added
   * are loaded. Each call makes one of its own, which can have other layers.
   *
   * @param protocol - What the package of the protocol gives, such as `wms()`.
   * @returns The client of the protocol, with its requests.
   * @throws {@link MapWorkerError} when it cannot be loaded.
   */
  async addProtocol<Client>({ url, options, connect }: Protocol<Client>): Promise<Client> {
    const protocol = this.#newNumber();
    const opened = openLink(this.#connection, protocol, (plugin) => this.#numberOf(plugin));
    this.#links.set(protocol, opened);
    try {
      await this.#connection.call({ kind: "addProtocol", protocol, url: pageUrl(url), options });
    } catch (error) {
      this.#links.delete(protocol);
      throw error;
    }
    return connect(opened.link);
  }

  /**
   * Adds a plugin that has a half on the main thread.
   *
   * @param plugin - That half, which adds the other one.
   * @returns The API of the plugin.
   */
  async use<T>(plugin: ClientPlugin<T>): Promise<T> {
    return plugin(this);
  }

  /**
   * Sends a message to every plugin, without an answer.
   *
   * @param message - The message. It is copied to the worker.
   */
  send<M extends PluginMessage>(message: M): void {
    this.#connection.post({ kind: "send", message });
  }

  /**
   * Listens to the worker and its plugins.
   *
   * @param type - What to listen to.
   * @param listener - Is called with each event.
   * @returns A function that stops listening.
   */
  on<K extends keyof MapWorkerEvents>(
    type: K,
    listener: (event: MapWorkerEvents[K]) => void,
  ): () => void {
    return this.#events.on(type, listener);
  }

  /** Ends the worker, unless it was passed in, and rejects what is still pending. */
  close(): void {
    this.#connection.end(new MapWorkerError("Closed", "The worker is closed"));
    this.#ownWorker?.terminate();
    this.#plugins.clear();
    this.#links.clear();
  }

  #newNumber(): number {
    const number = this.#nextNumber;
    this.#nextNumber += 1;
    return number;
  }

  #numberOf(plugin: object): number {
    const number = this.#numbers.get(plugin);
    if (number === undefined) {
      throw new TypeError("The plugin was not added to this worker");
    }
    return number;
  }

  #receive(event: ServerEvent): void {
    switch (event.kind) {
      case "message": {
        const plugin = this.#plugins.get(event.plugin);
        if (plugin !== undefined) {
          plugin.receive(event.message);
          this.#events.emit("message", { from: plugin.handle, message: event.message });
        }
        break;
      }
      case "protocolMessage":
        this.#links.get(event.protocol)?.emit("message", event.message);
        break;
      case "outdated":
        this.#events.emit("outdated", event.area);
        for (const protocol of event.protocols) {
          this.#links.get(protocol)?.emit("outdated", event.area);
        }
        break;
      case "failure":
        this.#events.emit("error", errorFromData(event.error));
        break;
    }
  }
}
