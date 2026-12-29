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
 * The values along a track or a route, for a chart. All lists have the same length, and a list is only
 * there when the file has such a value. Where a single position has none, it is `NaN`.
 */
export interface GpxProfile {
  /** How many positions there are in all, which can be more than in the lists. */
  readonly positions: number;
  /**
   * Where each segment begins, by its place in the lists. Between two segments nothing was recorded,
   * so a chart can have a gap there.
   */
  readonly starts: Uint32Array;
  /** In degrees. */
  readonly longitude: Float64Array;
  /** In degrees. */
  readonly latitude: Float64Array;
  /** How far it is from the beginning, in meters, without the way from one segment to the next. */
  readonly distance: Float64Array;
  /** In milliseconds since 1970, as for `new Date()`. */
  readonly time?: Float64Array;
  /** In meters. */
  readonly elevation?: Float32Array;
  /** In beats per minute. */
  readonly heartRate?: Float32Array;
  /** In revolutions per minute, of a crank or of a leg. */
  readonly cadence?: Float32Array;
  /** In watts. */
  readonly power?: Float32Array;
  /** In meters per second, as the device measured it. */
  readonly speed?: Float32Array;
  /** Of the air, in degrees Celsius. */
  readonly temperature?: Float32Array;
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
    /**
     * Gives the values along a track or a route, whose `id` is that of its feature.
     *
     * With `most`, there are at most so many positions, such as twice the width of a chart in pixels.
     * It has to be 2 or more. The first and the last position stay in, and so do the highest and the
     * lowest of each value, as far as there is room. The others are chosen by the elevation.
     */
    readonly profile: {
      readonly message: { readonly layer: string; readonly id: string; readonly most?: number };
      readonly answer: GpxProfile;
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
