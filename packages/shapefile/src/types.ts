/** Shared public types of @map-worker/shapefile. */
import type { BoundingBox, PluginContract } from "@map-worker/core/plugin";
import type { FeatureRule, FeatureStyle, NamedStyle } from "@map-worker/features";

/** Where a shapefile is. */
export interface ShapefileData {
  /**
   * The URL of a `.shp` or a zip, a `Blob` of one of them, or a list of files as from an
   * `<input>`. For a URL of a `.shp`, the worker also loads the files beside it: `.dbf`, `.prj` and
   * `.cpg`, and for a large one `.shx` and `.qix` or `.sbn`. In a `load` request, a URL has to be a
   * complete one, since the worker does not know the page.
   */
  readonly data: string | Blob | readonly File[];
  /** Which shapefile it is, when a zip or a list has several, such as `"data/roads"`. */
  readonly path?: string;
}

/** One of several shapefiles with the same in it, for some scales. */
export interface ShapefileLevel extends ShapefileData {
  /**
   * The scale at which it ends, such as 1,000,000 for 1:1,000,000. It is not used at that scale
   * itself. A larger one is further away.
   *
   * @defaultValue None: also from as far as can be.
   */
  readonly maxScaleDenominator?: number;
}

/** How files are asked for, when they are read in parts. */
export interface ShapefileRequests {
  /**
   * Parts with at most this many bytes between them come with one request. More of it is faster
   * with a server that is far away, and slower with one that is near.
   *
   * @defaultValue `16384`
   */
  readonly maxGap?: number;
  /**
   * How many requests for the same file there can be at the same time.
   *
   * @defaultValue `8`
   */
  readonly atOnce?: number;
}

/** What all layers have. */
export interface ShapefileLayerDetails {
  /** What the layer is asked for with. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /** How its shapes look, as for the layers of `@map-worker/features`. */
  readonly style?: FeatureStyle;
  /**
   * What is drawn at which scale, and how, as for the layers of `@map-worker/features`. The `filter`
   * of a rule is about the fields of the table, so that is read for the shapes in an image. It cannot
   * have a geometry. With `levels`, each file needs the fields of all rules.
   *
   * @defaultValue None: all shapes are drawn, with `style`.
   */
  readonly rules?: readonly FeatureRule[];
  /**
   * Other ways to draw it, such as in other colors, as for the layers of `@map-worker/features`. Each is
   * asked for by its name, as with `styles` of WMS, and the file is not read again for that.
   *
   * @defaultValue None: there is only the default style.
   */
  readonly styles?: readonly NamedStyle[];
  /**
   * The encoding of the text in the table, such as `"windows-1251"`.
   *
   * @defaultValue What the `.cpg` or the table says, or else UTF-8 or Windows-1252.
   */
  readonly encoding?: string;
  /** How its files are asked for, when they are read in parts. */
  readonly requests?: ShapefileRequests;
}

/**
 * A layer: with one shapefile as its `data`, or with several in `levels`, the one for the nearest
 * scales first. An image has the first level that fits its scale, and beyond the last one it is
 * empty. Until a level is there, one for further away is drawn in its place.
 */
export type ShapefileLayer = ShapefileLayerDetails &
  (
    | (ShapefileData & { readonly levels?: undefined })
    | {
        readonly levels: readonly ShapefileLevel[];
        readonly data?: undefined;
        readonly path?: undefined;
      }
  );

/** A record that is at a pixel, as in GeoJSON. */
export interface FoundRecord {
  readonly type: "Feature";
  /**
   * The number of the record in the file, from 1. With `levels`, only those of the first one have
   * it, since the same shape has another number in each file.
   */
  readonly id?: string;
  readonly geometry: null;
  readonly properties: Readonly<Record<string, unknown>>;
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
      /**
       * How many shapes there are. For a file that is read in parts, this is the number of its
       * records. With `levels`, it is that of the file with the most.
       */
      readonly shapes: number;
      /** How many parts of the files could not be read, or had to be repaired, so far. */
      readonly problems: number;
      /** How many bytes were read so far. A large file is read further as the map needs it. */
      readonly read: number;
      /** The box around all shapes, in degrees. There is none without a shape. */
      readonly bbox?: BoundingBox;
      /**
       * What could be better, for people: the shapes can be somewhat beside their place, or it takes
       * long to find them.
       */
      readonly warnings: readonly string[];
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
  init: {
    readonly signal: AbortSignal;
    /** Has the `Range` for a part of a file. The server has to get it. */
    readonly headers?: Readonly<Record<string, string>>;
    /**
     * How the cache of the browser is to be used. Parts of large files are not kept in it, since
     * Chromium would then load only one of them at a time.
     */
    readonly cache: "default" | "no-cache" | "no-store";
  },
) => Promise<Response>;

/** Converts between the coordinate system of a file and degrees, as what `proj4` gives. */
export interface ShapefileConversion {
  /** Gives the longitude and latitude in WGS 84 of a position in the file, x first. */
  readonly forward: (position: number[]) => readonly number[];
  /** Gives the position in the file of a longitude and latitude. */
  readonly inverse: (position: number[]) => readonly number[];
}

/**
 * Gives the conversion for a coordinate system: the default export of the module for `projector`.
 *
 * @param prj - The text of the `.prj`, as WKT.
 * @returns Nothing for a system that it does not know.
 */
export type ShapefileProjector = (prj: string) => ShapefileConversion | undefined;

/** What the plugin and the page say to each other. */
export interface ShapefileContract extends PluginContract {
  readonly options:
    | {
        readonly layers?: readonly ShapefileLayer[];
        /** The address of a proxy, with `{url}` where the link goes. */
        readonly proxy?: string;
        /** The complete URL of a module that downloads, which the worker imports. */
        readonly fetcher?: string;
        /** The complete URL of a module for other coordinate systems, which the worker imports. */
        readonly projector?: string;
        /** The most bytes that a shapefile can have that is loaded whole, unpacked. */
        readonly maxBytes?: number;
        /** How much of the shapes of large files stays in memory, in bytes. */
        readonly cacheBytes?: number;
      }
    | undefined;
  readonly messages: never;
  readonly requests: {
    /** Adds a layer. It is answered once it is there, and `status` events tell the rest. */
    readonly load: { readonly message: { readonly layer: ShapefileLayer }; readonly answer: void };
    /** Takes a layer away, also while it is loading. */
    readonly remove: { readonly message: { readonly layer: string }; readonly answer: void };
    /**
     * Replaces the `styles` of a layer, once it is loaded. The shapes are not read again. When a rule
     * is wrong, it is refused, and the layer keeps those that it had. A file of `levels` that no map
     * needed yet is not loaded to find that out.
     */
    readonly styles: {
      readonly message: { readonly layer: string; readonly styles: readonly NamedStyle[] };
      readonly answer: void;
    };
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
    /** What is at a pixel, the topmost first. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundRecord[];
    };
  };
}
