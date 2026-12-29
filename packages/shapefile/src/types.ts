/** Shared public types of @map-worker/shapefile. */
import type { BoundingBox, PluginContract } from "@map-worker/core/plugin";
import type { FeatureStyle, FoundFeature } from "@map-worker/features";

/** A layer with one shapefile. */
export interface ShapefileLayer {
  /** What the layer is asked for with. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /**
   * The URL of a `.shp` or a zip, a `Blob` of one of them, or a list of files as from an
   * `<input>`. For a URL of a `.shp`, the worker also loads the `.dbf`, `.prj` and `.cpg` beside it.
   * In a `load` request, a URL has to be a complete one, since the worker does not know the page.
   */
  readonly data: string | Blob | readonly File[];
  /** Which shapefile it is, when a zip or a list has several, such as `"data/roads"`. */
  readonly path?: string;
  /** How its shapes look, as for the layers of `@map-worker/features`. */
  readonly style?: FeatureStyle;
  /**
   * The encoding of the text in the table, such as `"windows-1251"`.
   *
   * @defaultValue What the `.cpg` or the table says, or else UTF-8 or Windows-1252.
   */
  readonly encoding?: string;
}

/** How the loading of a layer goes. */
export type ShapefileStatus =
  | {
      readonly type: "loading";
      /** How much was read. */
      readonly bytes: number;
      /** How much there is, when that is known. */
      readonly total?: number;
    }
  | {
      readonly type: "loaded";
      /** How long it took. */
      readonly milliseconds: number;
      /** How many records have a shape. */
      readonly shapes: number;
      /** How many parts of the files could not be read, or had to be repaired. */
      readonly problems: number;
      /** The box around all shapes, in degrees. There is none without a shape. */
      readonly bbox?: BoundingBox;
      /** Why the shapes can be somewhat beside their place, for people. */
      readonly warning?: string;
    }
  | {
      readonly type: "failed";
      /** Why, for people. */
      readonly message: string;
    };

/**
 * The default export of a module that downloads files from other sites, such as through a proxy with
 * a login. It runs in the worker, and gets complete addresses only.
 */
export type ShapefileFetcher = (
  url: string,
  init: { readonly signal: AbortSignal },
) => Promise<Response>;

/** What the plugin and the page say to each other. */
export interface ShapefileContract extends PluginContract {
  readonly options:
    | {
        readonly layers?: readonly ShapefileLayer[];
        /** The address of a proxy, with `{url}` where the link goes. */
        readonly proxy?: string;
        /** The complete URL of a module that downloads, which the worker imports. */
        readonly fetcher?: string;
        /** The most bytes that the files of a layer can have, unpacked. */
        readonly maxBytes?: number;
      }
    | undefined;
  readonly messages: never;
  readonly requests: {
    /** Adds a layer. It is answered once it is there, and `status` events tell the rest. */
    readonly load: { readonly message: { readonly layer: ShapefileLayer }; readonly answer: void };
    /** Takes a layer away, also while it is loading. */
    readonly remove: { readonly message: { readonly layer: string }; readonly answer: void };
    /** Says how far a layer is. */
    readonly status: {
      readonly message: { readonly layer: string };
      readonly answer: ShapefileStatus;
    };
  };
  /** How far a layer is: a few times each second while it is loading, and at the end. */
  readonly events: {
    readonly type: "status";
    readonly layer: string;
    readonly status: ShapefileStatus;
  };
  readonly info: {
    /**
     * What is at a pixel, the topmost first. The `id` of each is the number of its record in the
     * file, from 1. The `geometry` is `null`.
     */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
