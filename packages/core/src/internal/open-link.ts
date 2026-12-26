import type { AddedLayers, ProtocolLink, RequestLimits } from "../protocol-types.js";
import type { PluginContract } from "../types.js";
import type { Connection } from "./connection.js";
import { Emitter } from "./emitter.js";
import type { PluginHandle } from "./plugin-handle.js";

/** A link, and what gives it the messages of its server plugin. */
export interface OpenLink {
  readonly link: ProtocolLink;
  readonly receive: (message: unknown) => void;
}

/** @param numberOf - The number of a plugin of this worker. It throws for one of another. */
export function openLink(
  connection: Connection,
  protocol: number,
  numberOf: <C extends PluginContract>(plugin: PluginHandle<C>) => number,
): OpenLink {
  const events = new Emitter<{ message: unknown }>();
  return {
    receive: (message) => events.emit("message", message),
    link: {
      async request(request, { signal, timeoutMs, onLayerError = "fail" }: RequestLimits = {}) {
        if (timeoutMs !== undefined && !(timeoutMs >= 0)) {
          throw new RangeError(`timeoutMs has to be a number from 0, got ${timeoutMs}`);
        }
        const deadline =
          timeoutMs === undefined
            ? undefined
            : performance.timeOrigin + performance.now() + timeoutMs;
        return connection.call(
          { kind: "protocolRequest", protocol, request, deadline, onLayerError },
          // Only the worker has the layers that are done, so with "draw-rest" it keeps the time.
          { signal, timeoutMs: onLayerError === "fail" ? timeoutMs : undefined },
        );
      },
      async addLayers<C extends PluginContract>(
        handle: PluginHandle<C>,
        details?: unknown,
      ): Promise<AddedLayers> {
        const plugin = numberOf(handle);
        await connection.call({ kind: "addLayers", protocol, plugin, details });
        return {
          plugin,
          remove: async () => {
            await connection.call({ kind: "removeLayers", protocol, plugin });
          },
        };
      },
      on: (listener) => events.on("message", listener),
    },
  };
}
