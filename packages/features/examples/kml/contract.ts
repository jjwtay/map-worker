/** What the page and the KML plugin say to each other. The page gets no more of a file than this. */
import type { BoundingBox, PluginContract } from "@map-worker/core";
import type { FeatureStyle, FoundFeature } from "@map-worker/features";

export interface KmlOptions {
  /** The address of a proxy, with `{url}` where the link goes, for downloads from other sites. */
  readonly proxy?: string;
}

/** A file or a node in it. The node 0 is the file itself. */
export interface NodeRef {
  readonly file: number;
  readonly node: number;
}

/** Where to load a file from. The worker reads it. */
export interface KmlSource {
  readonly name: string;
  /** A file of the user, or the address of one. */
  readonly from: File | string;
  /** How many bytes there are, for a server that does not say so. */
  readonly bytes?: number;
}

/** One row of the tree, as it is shown now. */
export interface TreeRow extends NodeRef {
  readonly depth: number;
  readonly name: string;
  readonly kind: "file" | "folder" | "area" | "line" | "point" | "overlay" | "other";
  /** Whether what is in it is drawn. `none` is for what has nothing to draw. */
  readonly shown: "all" | "some" | "off" | "none";
  /** Whether it is open. Not there when it has nothing in it. */
  readonly open?: boolean;
  /** How many shapes are in a file or folder. */
  readonly shapes?: number;
  /** The image of an overlay or icon that is not there: it is loading, or why it cannot be shown. */
  readonly image?:
    | { readonly type: "loading" }
    | { readonly type: "failed"; readonly message: string };
  /** How the loading of a file goes. */
  readonly status?: FileStatus;
}

export type FileStatus =
  | { readonly type: "loading"; readonly bytes: number; readonly total?: number }
  | {
      readonly type: "loaded";
      readonly milliseconds: number;
      /** How many parts of the file could not be read. */
      readonly problems: number;
      /** How many links to styles led nowhere. */
      readonly missingStyles: number;
    }
  | { readonly type: "failed"; readonly message: string };

/** Where something is, and how it looks when it is selected. */
export interface Place {
  /** The name of its layer, for WMS and WFS. */
  readonly layer: string;
  /** Its features. None for a folder. */
  readonly ids: readonly string[];
  /** In degrees, or nothing when it has no geometry. */
  readonly bbox?: BoundingBox;
  /** The highlighted style that the KML has for it, when that is another one than usual. */
  readonly highlight?: FeatureStyle;
}

export interface KmlContract extends PluginContract {
  readonly options: KmlOptions | undefined;
  readonly messages: never;
  readonly requests: {
    /** Loads a file. It is answered once the file is in the tree, and events tell the rest. */
    readonly "kml:load": {
      readonly message: { readonly source: KmlSource };
      readonly answer: void;
    };
    /** Takes a file away, also while it is loading. */
    readonly "kml:remove": { readonly message: { readonly file: number }; readonly answer: void };
    readonly "kml:rows": {
      readonly message: { readonly offset: number; readonly limit: number };
      readonly answer: { readonly total: number; readonly rows: readonly TreeRow[] };
    };
    readonly "kml:open": {
      readonly message: NodeRef & { readonly open: boolean };
      readonly answer: void;
    };
    readonly "kml:show": {
      readonly message: NodeRef & { readonly shown: boolean };
      readonly answer: void;
    };
    /** Uses another proxy from now on, or none. What could not be loaded for overlays is tried again. */
    readonly "kml:proxy": {
      readonly message: { readonly proxy: string | undefined };
      readonly answer: void;
    };
    /**
     * Gives a file as it is where it came from. A file of the web is downloaded again. The name
     * `saving` is up to the page, and is in the events that say how far it is.
     */
    readonly "kml:save": {
      readonly message: { readonly saving: string; readonly from: KmlSource | number };
      readonly answer: { readonly name: string; readonly file: Blob };
    };
    /** Stops that. The request is then rejected. */
    readonly "kml:cancel": {
      readonly message: { readonly saving: string };
      readonly answer: void;
    };
    readonly "kml:place": { readonly message: NodeRef; readonly answer: Place };
  };
  readonly events:
    | {
        /** How much of a file to be saved is there. */
        readonly type: "kml:saving";
        readonly saving: string;
        readonly bytes: number;
        readonly total?: number;
      }
    | {
        /** The rows of the tree are not right any more. */
        readonly type: "kml:changed";
        /** The names of the layers there are now, the lowest first. */
        readonly layers: readonly string[];
      }
    | {
        /** A file has its first shapes, or all of them. */
        readonly type: "kml:placed";
        readonly file: number;
        readonly bbox: BoundingBox;
        readonly loaded: boolean;
      }
    | {
        /** An image was drawn. */
        readonly type: "kml:drawn";
        readonly shapes: number;
        readonly milliseconds: number;
      };
  readonly info: {
    /** The shapes at a pixel, the topmost first. The `node` of each is in its properties. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
