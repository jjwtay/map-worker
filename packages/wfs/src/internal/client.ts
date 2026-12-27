import type {
  EditAnswer,
  OutdatedArea,
  PluginContract,
  PluginHandle,
  ProtocolLink,
  RequestLimits,
} from "@map-worker/core/protocol";

import type {
  FeatureCollection,
  FeatureType,
  GetFeatureOptions,
  SelectOptions,
  TransactionOptions,
  TransactionResult,
  WfsLayers,
} from "../types.js";
import { type PageLimits, queryOf, selectionOf } from "./feature-request.js";
import type { WfsEvent, WfsRequest } from "./messages.js";
import { editsOf } from "./transaction-edits.js";

/** The events of a {@link WfsClient}. */
export interface WfsEvents {
  /** There are other feature types, or other fields: `getFeatureTypes` gives something new. */
  readonly featureTypes: WfsEvent;
  /**
   * Features in this area have changed. It is the area whose images are not right any more, so it
   * can be larger than the features.
   */
  readonly outdated: OutdatedArea;
}

/** The client of WFS in a worker: `addProtocol(wfs())` gives one. */
export class WfsClient {
  readonly #link: ProtocolLink;
  readonly #pages: PageLimits;
  readonly #timeoutMs: number | undefined;
  /** How to listen to each event. */
  readonly #listen: {
    readonly [K in keyof WfsEvents]: (listener: (event: WfsEvents[K]) => void) => () => void;
  };

  constructor(link: ProtocolLink, pages: PageLimits, timeoutMs: number | undefined) {
    this.#link = link;
    this.#pages = pages;
    this.#timeoutMs = timeoutMs;
    this.#listen = {
      outdated: (listener) => link.on("outdated", listener),
      // The server only sends these.
      featureTypes: (listener) => link.on("message", (event) => listener(event as WfsEvent)),
    };
  }

  /**
   * Adds the layers of a plugin, also those that it gets later.
   *
   * @param plugin - What `addPlugin` or `use` of the same worker gave.
   * @returns What to take them out again with.
   * @throws {@link MapWorkerError} when the plugin has no features to ask for, or was removed.
   */
  async addLayers<C extends PluginContract>(plugin: PluginHandle<C>): Promise<WfsLayers> {
    const { remove } = await this.#link.addLayers(plugin);
    return { remove };
  }

  /** The layers that have features, with their fields and the conditions that there can be. */
  async getFeatureTypes(): Promise<readonly FeatureType[]> {
    // The server always answers this request so.
    return (await this.#ask({ type: "getFeatureTypes" })) as readonly FeatureType[];
  }

  /**
   * Gives features, in pages.
   *
   * @param options - Which features, and what of them.
   * @returns The features, and where the next page starts when there are more.
   * @throws RangeError when `count` or `startIndex` cannot be right.
   * @throws {@link MapWorkerError} when the layer does not have what is asked for.
   *
   * @example
   * ```ts
   * const { features, nextStartIndex } = await client.getFeature({
   *   typeName: "towns",
   *   bbox: [4, 50, 6, 52],
   *   filter: { op: ">", field: "people", value: 10_000 },
   *   sortBy: [{ field: "people", descending: true }],
   *   count: 50,
   * });
   * ```
   */
  async getFeature(options: GetFeatureOptions): Promise<FeatureCollection> {
    const query = queryOf(options, this.#pages);
    // Likewise.
    return (await this.#ask({ type: "getFeature", query }, options)) as FeatureCollection;
  }

  /**
   * Counts features, without giving them.
   *
   * @param options - Which features.
   * @returns How many there are, whatever the `maxCount`.
   * @throws {@link MapWorkerError} when the layer does not have what is asked for.
   */
  async countFeatures(options: SelectOptions): Promise<number> {
    const selection = selectionOf(options);
    // Likewise.
    return (await this.#ask({ type: "countFeatures", selection }, options)) as number;
  }

  /**
   * Changes features: all of the changes are made, or none. Then the images of what has changed
   * are outdated, in every protocol.
   *
   * It is not stopped once it has started. So after a `Timeout`, or when it was aborted, the
   * changes can have been made.
   *
   * @param options - What to insert, update and delete. All of it has to be in the layers of one
   * plugin.
   * @returns The ids of the new features.
   * @throws {@link MapWorkerError} when a change cannot be made, such as with the code
   * `FeatureNotFound`, `InvalidFeature` or `NotEditable`.
   *
   * @example
   * ```ts
   * const { insertedIds } = await client.transaction({
   *   insert: [{ typeName: "towns", geometry, properties: { name: "Utrecht" } }],
   *   update: [{ typeName: "towns", id: "12", properties: { people: 1200 } }],
   *   delete: [{ typeName: "towns", id: "13" }],
   * });
   * ```
   */
  async transaction(options: TransactionOptions): Promise<TransactionResult> {
    const { insert = [] } = options;
    const answer = await this.#ask({ type: "transaction", edits: editsOf(options) }, options);
    // Likewise.
    const { ids } = answer as EditAnswer;
    // They were inserted last.
    return { insertedIds: ids.slice(ids.length - insert.length) };
  }

  /**
   * Listens to WFS.
   *
   * @param type - What to listen to.
   * @param listener - Is called with each event.
   * @returns A function that stops listening.
   */
  on<K extends keyof WfsEvents>(type: K, listener: (event: WfsEvents[K]) => void): () => void {
    return this.#listen[type](listener);
  }

  async #ask(
    request: WfsRequest,
    { signal, timeoutMs = this.#timeoutMs }: Omit<RequestLimits, "onLayerError"> = {},
  ): Promise<unknown> {
    return this.#link.request(request, { signal, timeoutMs });
  }
}
