/** The messages between the page and the worker. They are not public, and change together. */
import type { OnLayerError, OutdatedArea, PluginMessage } from "../types.js";
import type { ErrorData } from "./error.js";

/** Where finished images are kept, with all defaults filled in. */
export type CacheConfig =
  | false
  | { readonly maxBytes: number; readonly maxAheadBytes: number }
  | { readonly url: string; readonly options: unknown };

/** What the page asks about a plugin. The page gives plugins and protocols their numbers. */
type PluginCall =
  | {
      readonly kind: "addPlugin";
      readonly plugin: number;
      readonly url: string;
      readonly options: unknown;
    }
  | { readonly kind: "removePlugin"; readonly plugin: number }
  | { readonly kind: "request"; readonly plugin: number; readonly message: PluginMessage };

/** What the page asks about a protocol. */
export type ProtocolCall =
  | {
      readonly kind: "addProtocol";
      readonly protocol: number;
      readonly url: string;
      readonly options: unknown;
    }
  | {
      readonly kind: "addLayers";
      readonly protocol: number;
      readonly plugin: number;
      readonly details: unknown;
    }
  | { readonly kind: "removeLayers"; readonly protocol: number; readonly plugin: number }
  | {
      readonly kind: "protocolRequest";
      readonly protocol: number;
      readonly request: unknown;
      readonly deadline: number | undefined;
      readonly onLayerError: OnLayerError;
    };

/** What the page asks, and has an answer to. */
export type Call = PluginCall | ProtocolCall;

export type ToServer =
  | { readonly kind: "start"; readonly cache: CacheConfig }
  | (Call & { readonly id: number })
  | { readonly kind: "abort"; readonly id: number }
  /** Without `plugin`, to every one of them. */
  | {
      readonly kind: "send";
      readonly plugin?: number | undefined;
      readonly message: PluginMessage;
    };

/** What the worker says without being asked. */
export type ServerEvent =
  | { readonly kind: "message"; readonly plugin: number; readonly message: PluginMessage }
  | { readonly kind: "protocolMessage"; readonly protocol: number; readonly message: unknown }
  /** `protocols` are those that have the layer. */
  | {
      readonly kind: "outdated";
      readonly area: OutdatedArea;
      readonly protocols: readonly number[];
    }
  | { readonly kind: "failure"; readonly error: ErrorData };

export type ToClient =
  | { readonly kind: "ready" }
  | { readonly kind: "answer"; readonly id: number; readonly value: unknown }
  | { readonly kind: "error"; readonly id: number; readonly error: ErrorData }
  | ServerEvent;
