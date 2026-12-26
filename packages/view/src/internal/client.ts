import type {
  DrawAnswer,
  OutdatedArea,
  PluginContract,
  PluginHandle,
  ProtocolLink,
} from "@map-worker/core/protocol";

import type { GetViewOptions, ViewCamera, ViewLayers, ViewMessage } from "../types.js";
import { viewRequest } from "./view-request.js";

/** The events of a {@link ViewClient}. */
export interface ViewEvents {
  /** The image of a layer in the view is not right any more: ask for the view again. */
  readonly outdated: OutdatedArea;
}

/** A plugin whose contract has a {@link ViewMessage} with this camera among its `messages`. */
export interface ViewReceiver<Camera extends ViewCamera> {
  /** Sends the camera to the plugin. */
  readonly send: (message: ViewMessage<Camera>) => void;
}

/** The client of a 3D view in a worker: `addProtocol(view())` gives one. */
export class ViewClient<Camera extends ViewCamera = ViewCamera> {
  readonly #link: ProtocolLink;
  readonly #timeoutMs: number | undefined;
  /** The plugins that get the camera. */
  readonly #receivers = new Set<ViewReceiver<Camera>>();

  constructor(link: ProtocolLink, timeoutMs: number | undefined) {
    this.#link = link;
    this.#timeoutMs = timeoutMs;
  }

  /**
   * Adds the layers of a plugin, also those that it gets later. From then on, it gets the camera
   * of each view.
   *
   * @param plugin - What `addPlugin` of the same worker gave. The `messages` of its contract need
   * a {@link ViewMessage}.
   * @returns What to take them out again with.
   * @throws {@link MapWorkerError} when none of the layers has the CRS `"SCREEN"`, or the plugin
   * was removed.
   */
  async addLayers<C extends PluginContract>(
    plugin: PluginHandle<C> & ViewReceiver<Camera>,
  ): Promise<ViewLayers> {
    const { remove } = await this.#link.addLayers(plugin);
    this.#receivers.add(plugin);
    return {
      remove: async () => {
        this.#receivers.delete(plugin);
        await remove();
      },
    };
  }

  /**
   * Draws the whole screen for a camera. The image never comes from the cache.
   *
   * @param options - Which layers, and for which camera.
   * @returns The image. Close it when it is not needed any more.
   * @throws RangeError when an option cannot be right.
   * @throws {@link MapWorkerError} when the worker cannot draw it.
   */
  async getView(options: GetViewOptions<Camera>): Promise<ImageBitmap> {
    const { camera, signal, timeoutMs = this.#timeoutMs } = options;
    const request = viewRequest(options);
    signal?.throwIfAborted();
    // They arrive in this order, and all layers start to draw before the next message is read.
    for (const receiver of this.#receivers) {
      receiver.send({ type: "view", camera });
    }
    const answer = await this.#link.request(request, { signal, timeoutMs });
    // The server always answers with an image, and without a format it is no `Blob`.
    return (answer as DrawAnswer).image as ImageBitmap;
  }

  /**
   * Listens to the view.
   *
   * @param type - What to listen to.
   * @param listener - Is called with each event.
   * @returns A function that stops listening.
   */
  on<K extends keyof ViewEvents>(type: K, listener: (event: ViewEvents[K]) => void): () => void {
    return this.#link.on(type, listener);
  }
}
