/** Shared public types of @map-worker/gpx. */
import type { BoundingBox, PluginContract } from "@map-worker/core/plugin";
import type { FeatureRule, FeatureStyle, FoundFeature } from "@map-worker/features";

/** A GPX file, which can be compressed with gzip, as the `.gpx.gz` of some exports. */
export interface GpxFile {
  /** What it is called in requests, and in the field `file`. No two files of a layer have the same. */
  readonly id: string;
  /**
   * The file, or the URL of one. The worker reads it. In a `load` request, the URL has to be a
   * complete one, since the worker does not know the page.
   */
  readonly data: Blob | string;
}

/** A layer with the tracks, routes and waypoints of any number of files. */
export interface GpxLayer {
  /** What the layer is asked for with. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /**
   * The files that it begins with.
   *
   * @defaultValue None: they can be added later, with the request `load`.
   */
  readonly files?: readonly GpxFile[];
  /**
   * How all of it looks, as for the layers of `@map-worker/features`.
   *
   * @defaultValue That of `features`. Without `rules` too, a track or route has the color that its
   * file gives it.
   */
  readonly style?: FeatureStyle;
  /**
   * What is drawn at which scale, and how, as for the layers of `@map-worker/features`. The `filter`
   * of a rule can have any field, such as `kind` or `distance`.
   *
   * @defaultValue None: everything is drawn, with `style`.
   */
  readonly rules?: readonly FeatureRule[];
}

/** How the loading of a file goes. */
export type GpxStatus =
  | {
      readonly type: "loading";
      /** How much was read. It is 0 while the file waits for others. */
      readonly bytes: number;
      /** How much there is, when that is known. */
      readonly total?: number;
    }
  | {
      readonly type: "loaded";
      /** How long it took, without the wait for others. */
      readonly milliseconds: number;
      /** How many tracks, routes and waypoints it has. */
      readonly features: number;
      /** How many parts of the file could not be read, such as a position without a longitude. */
      readonly problems: number;
      /** The box around all of it, in degrees. There is none without a position. */
      readonly bbox?: BoundingBox;
    }
  | {
      readonly type: "failed";
      /** Why, for people. */
      readonly message: string;
      /** How many tracks, routes and waypoints were read before that. They stay on the map. */
      readonly features: number;
    };

/** How far one of the files of a layer is. */
export interface GpxFileStatus {
  /** The `id` of the file. */
  readonly file: string;
  readonly status: GpxStatus;
}

/**
 * The default export of a module that downloads files from other sites, such as through a proxy with
 * a login. It runs in the worker, and gets complete addresses only.
 */
export type GpxFetcher = (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;

/** What the plugin and the page say to each other. */
export interface GpxContract extends PluginContract {
  readonly options: {
    readonly layers: readonly GpxLayer[];
    /** The address of a proxy, with `{url}` where the link goes. */
    readonly proxy?: string;
    /** The complete URL of a module that downloads, which the worker imports. */
    readonly fetcher?: string;
    /** The change in meters from which the elevation goes up or down. */
    readonly minElevationChange?: number;
    /** The most bytes that a file can have, unpacked. */
    readonly maxBytes?: number;
  };
  readonly messages: never;
  readonly requests: {
    /** Adds files to a layer. It is answered at once, and `status` events tell the rest. */
    readonly load: {
      readonly message: { readonly layer: string; readonly files: readonly GpxFile[] };
      readonly answer: void;
    };
    /** Takes a file away, also while it is loading. */
    readonly remove: {
      readonly message: { readonly layer: string; readonly file: string };
      readonly answer: void;
    };
    /** Says how far each file of a layer is, in the order in which they were added. */
    readonly status: {
      readonly message: { readonly layer: string };
      readonly answer: readonly GpxFileStatus[];
    };
  };
  /** How far a file is: a few times each second while it is loading, and at the end. */
  readonly events: GpxFileStatus & {
    readonly type: "status";
    readonly layer: string;
  };
  readonly info: {
    /** What is at a pixel, the topmost first, without its geometry. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
