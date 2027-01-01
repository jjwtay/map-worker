/**
 * The types that a protocol is made of: its half in the worker, a {@link ServerPlugin}, and its
 * half on the page, a {@link Protocol}. They can change until WMS, XYZ and WMTS work with them.
 */
import type {
  EditAnswer,
  FeatureDescription,
  FeatureEdit,
  FeaturePage,
  FeatureQuery,
  FeatureSelection,
} from "./feature-types.js";
import type { ErrorData } from "./internal/error.js";
import type { PluginHandle } from "./internal/plugin-handle.js";
import type { LayerLabel } from "./label-types.js";
import type { LegendRequest } from "./plugin-types.js";
import type {
  DrawOptions,
  FeatureInfoAnswer,
  InfoOptions,
  MapLayer,
  OnLayerError,
  OutdatedArea,
  PluginContract,
} from "./types.js";

/** Layers that the application has added to a protocol: those of one plugin. */
export interface OfferedLayers<Details = unknown> {
  /** The number of the plugin, as {@link AddedLayers} has it. */
  readonly plugin: number;
  /** The layers that the plugin has now. */
  readonly layers: readonly MapLayer[];
  /** The formats in which it says what is at a pixel. */
  readonly infoFormats: readonly string[];
  /** What can be done with the features of the plugin. Without it, it has none to ask for. */
  readonly features?: "read" | "edit";
  /** What the protocol was told about them, as its half on the page has sent it. */
  readonly details: Details;
}

/** How one request is answered. A server plugin passes it on, and does not have to look at it. */
export interface RequestContext {
  /** Is aborted when nobody waits for the answer any more. */
  readonly signal: AbortSignal;
  /** When it has to be done, in milliseconds since 1970: threads do not share another clock. */
  readonly deadline?: number | undefined;
  /** What to do when a layer fails or takes too long. */
  readonly onLayerError: OnLayerError;
}

/** An image that was drawn, or came from the cache. */
export interface DrawAnswer {
  /** The image, which is transferred to the page when this is the answer to a request. */
  readonly image: ImageBitmap | Blob;
  /** Why layers are missing in it. */
  readonly failed: readonly ErrorData[];
}

/** What to ask about a pixel, and of whom. */
export interface InfoJob extends InfoOptions {
  /** The number of the only plugin to ask. The layers of others are left out. */
  readonly plugin?: number | undefined;
}

/** What there is at a pixel. */
export interface InfoAnswer {
  /** The layers that have something there, the topmost first. */
  readonly answers: readonly FeatureInfoAnswer<unknown>[];
  /** Why layers could not answer. */
  readonly failed: readonly ErrorData[];
}

/** The texts of a map. */
export interface LabelAnswer {
  /** Those of each layer, in the order of the layers: the last are on top. */
  readonly labels: readonly LayerLabel[];
  /** Why layers could not give theirs. */
  readonly failed: readonly ErrorData[];
}

/** One symbol of a legend, and what it means. */
export interface LegendPart {
  /** What it means, for people. */
  readonly title?: string;
  /** The symbol, which can have another size than what was asked for. */
  readonly image: ImageBitmap;
}

/** The legend of a layer. */
export interface LegendAnswer {
  /**
   * The symbols, in the order in which they are shown. There are none for a layer without a legend.
   * Their images are transferred to the page when this is the answer to a request.
   */
  readonly entries: readonly LegendPart[];
}

/** What a server plugin can do with the core. It only reaches the layers that were added to it. */
export interface ServerHost<Details = unknown, Message = unknown> {
  /** The layers that the application has added to this protocol, in that order. */
  readonly layers: () => readonly OfferedLayers<Details>[];
  /** Draws an image, or takes it from the cache that all protocols share. */
  readonly draw: (options: DrawOptions, context: RequestContext) => Promise<DrawAnswer>;
  /**
   * Draws images into the cache while the page asks for nothing, one at a time, for `draw` to find
   * them there. Those that were given last are drawn first. Any request stops this, and it goes on
   * after it. Nothing is said of those that fail, and without a cache nothing is drawn.
   *
   * @returns A function that drops those that are not drawn yet.
   */
  readonly drawLater: (maps: readonly DrawOptions[]) => () => void;
  /** Asks the plugins of the layers what is at a pixel. */
  readonly featureInfo: (job: InfoJob, context: RequestContext) => Promise<InfoAnswer>;
  /** Asks the plugins of the layers for the texts of a map. What only matters for its image is not used. */
  readonly labels: (options: DrawOptions, context: RequestContext) => Promise<LabelAnswer>;
  /** Asks the plugin of a layer what its symbols mean. */
  readonly legend: (request: LegendRequest, context: RequestContext) => Promise<LegendAnswer>;
  /** Says which fields the features of a layer have, and which conditions it can look for. */
  readonly describeFeatures: (layer: string) => FeatureDescription;
  /** Gives features of a layer. */
  readonly queryFeatures: (query: FeatureQuery, context: RequestContext) => Promise<FeaturePage>;
  /** Counts features of a layer. */
  readonly countFeatures: (selection: FeatureSelection, context: RequestContext) => Promise<number>;
  /**
   * Makes all of the changes or none. They have to be for the layers of one plugin. Edits that
   * have started are not stopped: they can be made although the request was aborted or took too
   * long.
   */
  readonly editFeatures: (
    edits: readonly FeatureEdit[],
    context: RequestContext,
  ) => Promise<EditAnswer>;
  /** Sends a message to the half of the protocol on the page. */
  readonly send: (message: Message) => void;
}

/**
 * The half of a protocol that runs in the worker: it turns requests into images to draw. The
 * default export of its module is a class that implements this, whose constructor takes a
 * {@link ServerHost} and the options of the {@link Protocol}, or a function that makes one.
 *
 * Bundlers copy the module as it is, so it must not import anything but types.
 */
export interface ServerPlugin<Request = unknown> {
  /** What takes time before there can be requests. */
  readonly init?: () => void | Promise<void>;
  /**
   * Looks at the layers of a plugin before they are added, and gives the reason when this protocol
   * cannot have them. `addLayers` is then rejected with it, and nothing changes. The plugin can
   * have no layers yet. It is not asked again when they change.
   */
  readonly checkLayers?: (layers: OfferedLayers) => ErrorData | undefined;
  /** Answers a request of the half on the page. */
  readonly onRequest: (request: Request, context: RequestContext) => unknown;
  /** Is called after {@link ServerHost.layers} has changed. */
  readonly onLayersChanged?: () => void;
}

/** The limits of one request of a protocol. */
export interface RequestLimits {
  /** Aborts the request. The promise is rejected with the reason of the signal. */
  readonly signal?: AbortSignal | undefined;
  /** How long it can take, in milliseconds. Without it, there is no limit. */
  readonly timeoutMs?: number | undefined;
  /**
   * What to do when a layer fails or takes too long. With `"draw-rest"` the worker keeps the
   * time, since only it has the layers that are done.
   *
   * @defaultValue `"fail"`
   */
  readonly onLayerError?: OnLayerError | undefined;
}

/** The layers of one plugin that were added to a protocol. */
export interface AddedLayers {
  /** The number of the plugin, for {@link InfoJob}. */
  readonly plugin: number;
  /** Takes them out of this protocol again. The plugin stays, for the other protocols. */
  readonly remove: () => Promise<void>;
}

/** The events of a {@link ProtocolLink}. */
export interface LinkEvents {
  /** What {@link ServerHost.send} was given. */
  readonly message: unknown;
  /** Images of this area are not right any more. Only for layers that the protocol has. */
  readonly outdated: OutdatedArea;
}

/** What the half of a protocol on the page reaches its other half with. */
export interface ProtocolLink {
  /**
   * Sends a request to {@link ServerPlugin.onRequest}, and resolves with its answer.
   *
   * @throws RangeError when `timeoutMs` cannot be right.
   * @throws {@link MapWorkerError} when the worker cannot answer it.
   */
  readonly request: (request: unknown, limits?: RequestLimits) => Promise<unknown>;
  /** Adds the layers of a plugin. A plugin that has been added before gets the new details. */
  readonly addLayers: <C extends PluginContract>(
    plugin: PluginHandle<C>,
    details?: unknown,
  ) => Promise<AddedLayers>;
  /** Listens to an event. Gives a function that stops it. */
  readonly on: <K extends keyof LinkEvents>(
    type: K,
    listener: (event: LinkEvents[K]) => void,
  ) => () => void;
}

/** A protocol for {@link MapWorker.addProtocol}: where its half in the worker is, and its client. */
export interface Protocol<Client> {
  /** The URL of the module whose default export is the {@link ServerPlugin}. */
  readonly url: string | URL;
  /** What the server plugin gets as its options. It is copied to the worker. */
  readonly options?: unknown;
  /** Makes the client that the application uses. */
  readonly connect: (link: ProtocolLink) => Client;
}
