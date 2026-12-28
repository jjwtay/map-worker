/** Shared public types of @map-worker/kml. */
import type { BoundingBox, PluginContract } from "@map-worker/core/plugin";
import type { FeatureStyle, FoundFeature } from "@map-worker/features";

/** A KML or KMZ file. It becomes one layer. */
export interface KmlFile {
  /** The name of its layer. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /**
   * The file, or the URL of one. The worker reads it. In a `load` request, the URL has to be a
   * complete one, since the worker does not know the page.
   */
  readonly data: Blob | string;
  /** How many bytes there are, for a server that does not say so. It is only used for `total`. */
  readonly bytes?: number;
}

/** How the loading of a file goes. */
export type KmlStatus =
  | {
      readonly type: "loading";
      /** How much was read. */
      readonly bytes: number;
      /** How much there is, when that is known. */
      readonly total?: number;
      /** The box around what the map has so far, in degrees. */
      readonly bbox?: BoundingBox;
    }
  | {
      readonly type: "loaded";
      /** How long it took. */
      readonly milliseconds: number;
      /** How many parts of the file could not be read. */
      readonly problems: number;
      /** How many placemarks link to a style that is not there. */
      readonly missingStyles: number;
      /**
       * The box around all of it, in degrees, with the regions of its network links. What is hidden
       * only counts when there is nothing else, and a file without anything to draw has none.
       */
      readonly bbox?: BoundingBox;
    }
  | {
      readonly type: "failed";
      /** Why, for people. What was read before that stays on the map. */
      readonly message: string;
    };

/**
 * The default export of a module that downloads files and images from other sites, such as through a
 * proxy with a login. It runs in the worker, and gets complete addresses only.
 */
export type KmlFetcher = (url: string, init: { readonly signal: AbortSignal }) => Promise<Response>;

/** A document, folder, placemark or anything else in a file, without what is in it. */
export interface KmlNode {
  /** Its number in the file, for requests, and the property `node` of its features. The file has 0. */
  readonly node: number;
  /** Its name, or something of its data that is like one. */
  readonly name: string;
  /** `other` is for what is not drawn, such as an overlay of the screen. */
  readonly kind: "file" | "folder" | "area" | "line" | "point" | "overlay" | "other";
  /**
   * Whether what is in it is drawn. `none` is for what has nothing to draw. A network link that is
   * not loaded can be shown, too.
   */
  readonly shown: "all" | "some" | "off" | "none";
  /** How many nodes are directly in it. */
  readonly children: number;
  /** How many placemarks and overlays that can be drawn are in it, or 1 when it is one. */
  readonly shapes: number;
  /** Whether the file says that a folder is open at first. */
  readonly open: boolean;
  /**
   * For a network link: how far the file is that it leads to. One that is hidden waits until it is
   * shown, and one with a region until that is on the map and large enough there. It can wait again
   * later, when there are too many others. One that failed is tried again when it is shown again.
   */
  readonly link?:
    | { readonly type: "waiting" | "loading" }
    | {
        readonly type: "loaded";
        /** Why it could not be refreshed the last time. What was loaded before is there still. */
        readonly outdated?: string;
      }
    | { readonly type: "failed"; readonly message: string };
  /** The image of an overlay or icon that is not there: it is loading, or why it cannot be shown. */
  readonly image?:
    | { readonly type: "loading" }
    | { readonly type: "failed"; readonly message: string };
}

/** Some of what is directly in a node. */
export interface KmlNodes {
  /** The node itself, which says how many `children` it has. */
  readonly parent: KmlNode;
  readonly nodes: readonly KmlNode[];
}

/** Where a node is, and how it looks when it is selected. */
export interface KmlPlace {
  /** The ids of its features, for WFS. A folder has none. */
  readonly ids: readonly string[];
  /**
   * The box around all that is in it, in degrees, or nothing when it has no geometry. It has the
   * regions of network links that are not loaded, too.
   */
  readonly bbox?: BoundingBox;
  /** The highlighted style that the file has for it, when that is another one than usual. */
  readonly highlight?: FeatureStyle;
}

/** A node of a file. */
export interface KmlNodeRef {
  /** The name of the file. */
  readonly file: string;
  /** The number of the node. */
  readonly node: number;
}

/** What the plugin and the page say to each other. */
export interface KmlContract extends PluginContract {
  readonly options:
    | {
        readonly files?: readonly KmlFile[];
        /** The address of a proxy, with `{url}` where the link goes. */
        readonly proxy?: string;
        /** Whether the files that network links lead to are loaded. They are without this. */
        readonly networkLinks?: boolean;
        /** The complete URL of a module that downloads, which the worker imports. */
        readonly fetcher?: string;
      }
    | undefined;
  readonly messages: never;
  readonly requests: {
    /** Adds a file. It is answered once there is a layer, and `status` events tell the rest. */
    readonly load: { readonly message: { readonly file: KmlFile }; readonly answer: void };
    /** Takes a file away, also while it is loading. */
    readonly remove: { readonly message: { readonly file: string }; readonly answer: void };
    /** Says how far a file is. */
    readonly status: { readonly message: { readonly file: string }; readonly answer: KmlStatus };
    /** Gives what is directly in a node, from `offset`, which is 0 without one. */
    readonly nodes: {
      readonly message: KmlNodeRef & { readonly offset?: number; readonly limit: number };
      readonly answer: KmlNodes;
    };
    /** Shows or hides a node, and all that is in it. */
    readonly show: {
      readonly message: KmlNodeRef & { readonly shown: boolean };
      readonly answer: void;
    };
    /** Says where a node is. */
    readonly place: { readonly message: KmlNodeRef; readonly answer: KmlPlace };
    /**
     * Uses another proxy from now on, or none. Images and linked files that could not be loaded are
     * tried again. It is an error when there is a `fetcher`.
     */
    readonly proxy: {
      readonly message: { readonly proxy: string | undefined };
      readonly answer: void;
    };
  };
  readonly events:
    | {
        /** How far a file is: a few times each second while it is loading, and at the end. */
        readonly type: "status";
        readonly file: string;
        readonly status: KmlStatus;
      }
    | {
        /** The `image` of some nodes of a file is another one now. */
        readonly type: "images";
        readonly file: string;
      }
    | {
        /**
         * The `link` of some nodes of a file is another one now, or there is something else in
         * them. The `bbox` of the status of the file can be another one, too.
         *
         * When a link was refreshed, nodes that are there again have the same numbers as before. The
         * others are gone, and a request about one of them fails. The features have new ids.
         */
        readonly type: "links";
        readonly file: string;
      };
  readonly info: {
    /** What is at a pixel, the topmost first. The `node` of each is in its properties. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
