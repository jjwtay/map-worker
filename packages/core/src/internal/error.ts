/**
 * What went wrong. The first seven are named as in WMS 1.3.0.
 *
 * - `InvalidFormat`: the browser cannot write images of this format, or the plugin does not
 *   answer in it.
 * - `InvalidCRS`: the layer does not have this coordinate reference system.
 * - `LayerNotDefined`: the protocol has no such layer.
 * - `StyleNotDefined`: the layer does not have this style.
 * - `LayerNotQueryable`: the layer cannot be asked what is at a pixel.
 * - `InvalidPoint`: the pixel is not in the map.
 * - `OperationNotSupported`: the layer does not have what is asked for, such as a legend.
 * - `FeaturesNotSupported`: the layer has no features to ask for.
 * - `InvalidFilter`: the layer cannot look for features so: it does not have the condition or the
 *   field, or the page cannot be one.
 * - `NotEditable`: the features can only be read, or are not of one plugin.
 * - `InvalidFeature`: a feature cannot be as an edit has it.
 * - `FeatureNotFound`: the layer has no feature with the id of an edit.
 * - `DuplicateLayer`: another plugin has a layer of this name.
 * - `InvalidLayer`: a layer of a plugin cannot be used, such as one without a CRS.
 * - `PluginNotLoaded`: the module of a plugin or a protocol could not be loaded, or failed to start.
 * - `PluginFailed`: a plugin or a protocol threw an error, or gave something that cannot be used.
 * - `CacheFailed`: the image cache could not be loaded or threw an error. Maps go on without it.
 * - `Timeout`: the request took longer than its `timeoutMs`.
 * - `WorkerFailed`: the worker could not be started, or had an error that nothing caught.
 * - `Closed`: the worker was closed, or the plugin removed.
 */
export type MapWorkerErrorCode =
  | "InvalidFormat"
  | "InvalidCRS"
  | "LayerNotDefined"
  | "StyleNotDefined"
  | "LayerNotQueryable"
  | "InvalidPoint"
  | "OperationNotSupported"
  | "FeaturesNotSupported"
  | "InvalidFilter"
  | "NotEditable"
  | "InvalidFeature"
  | "FeatureNotFound"
  | "DuplicateLayer"
  | "InvalidLayer"
  | "PluginNotLoaded"
  | "PluginFailed"
  | "CacheFailed"
  | "Timeout"
  | "WorkerFailed"
  | "Closed";

/** An error as it is sent from the worker, which cannot send classes. */
export interface ErrorData {
  readonly code: MapWorkerErrorCode;
  readonly message: string;
  readonly layer?: string | undefined;
}

/** Is thrown when the worker or a plugin cannot do what was asked. */
export class MapWorkerError extends Error {
  override readonly name = "MapWorkerError";
  /** What went wrong. */
  readonly code: MapWorkerErrorCode;
  /** The name of the layer, when it is about one. */
  readonly layer: string | undefined;

  /**
   * @param code - What went wrong.
   * @param message - The same, for people.
   * @param layer - The name of the layer, when it is about one.
   */
  constructor(code: MapWorkerErrorCode, message: string, layer?: string) {
    super(message);
    this.code = code;
    this.layer = layer;
  }
}

/** What to say about anything that was thrown. */
export function messageOf(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason);
}

/** Whether it is an error of ours. A plugin that was bundled has a class of its own for them. */
function isWorkerError(reason: unknown): reason is MapWorkerError {
  return (
    reason instanceof MapWorkerError ||
    (reason instanceof Error &&
      reason.name === "MapWorkerError" &&
      "code" in reason &&
      typeof reason.code === "string")
  );
}

/** `reason` as an error of ours: itself, or one with `code` that says what it says. */
export function asWorkerError(
  reason: unknown,
  code: MapWorkerErrorCode,
  what: string,
  layer?: string,
): MapWorkerError {
  return isWorkerError(reason)
    ? reason
    : new MapWorkerError(code, `${what}: ${messageOf(reason)}`, layer);
}

/** The error for sending it from the worker. */
export function toData({ code, message, layer }: MapWorkerError): ErrorData {
  return { code, message, layer };
}

/** The error that was sent from the worker. */
export function errorFromData({ code, message, layer }: ErrorData): MapWorkerError {
  return new MapWorkerError(code, message, layer);
}
