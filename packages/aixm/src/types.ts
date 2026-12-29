/** Shared public types of @map-worker/aixm. */
import type { ChartColors } from "@aixm-ts/symbols";
import type { BoundingBox, PluginContract } from "@map-worker/core/plugin";
import type { FoundFeature } from "@map-worker/features";

export type { ChartColors } from "@aixm-ts/symbols";

/** A file of AIXM 5.1, 5.1.1 or 5.2, such as the data of a country or a digital NOTAM. */
export interface AixmFile {
  /** What it is called in requests, and in the field `file`. No two files have the same. */
  readonly id: string;
  /**
   * The file, or the URL of one. It can be compressed with gzip. The worker reads it. In a `load`
   * request, the URL has to be a complete one, since the worker does not know the page.
   */
  readonly data: Blob | string;
}

/** A layer with some of the types of features, from all files. */
export interface AixmLayer {
  /** What the layer is asked for with. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /**
   * The names of the features in AIXM, such as `Airspace` or `Navaid`.
   *
   * @defaultValue All.
   */
  readonly types?: readonly string[];
  /**
   * The colors that are not the usual ones, such as `lines: "#a21caf"`.
   *
   * @defaultValue Those of `@aixm-ts/symbols`.
   */
  readonly colors?: Partial<ChartColors>;
  /**
   * The largest scale denominator at which a type is drawn, such as `{ VerticalStructure: 1_000_000 }`
   * for obstacles from 1 to 1,000,000 on. `Infinity` draws it at every scale. Clicks only find what is
   * drawn, and WFS finds everything.
   *
   * @defaultValue One that fits the type: airspaces at every scale, and the lights of runways only from
   * close.
   */
  readonly maxScaleDenominators?: Readonly<Record<string, number>>;
  /**
   * Whether what is temporary is marked, such as an airport that a NOTAM closes: with an orange ring
   * around a symbol, and an orange band along an area or a line.
   *
   * @defaultValue `true`
   */
  readonly marksChanges?: boolean;
}

/** How the loading of a file goes. */
export type AixmStatus =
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
      /** How many features it has, or says something of. */
      readonly features: number;
      /** How many parts of the file could not be read, such as a geometry without coordinates. */
      readonly problems: number;
      /** The box around all of it that has a place, in degrees. */
      readonly bbox?: BoundingBox;
    }
  | {
      readonly type: "failed";
      /** Why, for people. */
      readonly message: string;
      /** How many features were read before that. They stay on the map. */
      readonly features: number;
    };

/** How far one of the files is. */
export interface AixmFileStatus {
  /** The `id` of the file. */
  readonly file: string;
  /** Whether it is shown, which the request `show` changes. */
  readonly shown: boolean;
  /** How the loading goes. */
  readonly status: AixmStatus;
}

/**
 * The default export of a module that downloads files from other sites, such as through a proxy with
 * a login. It runs in the worker, and gets complete addresses only.
 */
export type AixmFetcher = (
  url: string,
  init: { readonly signal: AbortSignal },
) => Promise<Response>;

/** What the plugin and the page say to each other. */
export interface AixmContract extends PluginContract {
  readonly options: {
    readonly layers: readonly AixmLayer[];
    readonly files?: readonly AixmFile[];
    /** The moment that is shown. Without it, it is now, and the map changes by itself. */
    readonly date?: Date;
    /** The address of a proxy, with `{url}` where the link goes. */
    readonly proxy?: string;
    /** The complete URL of a module that downloads, which the worker imports. */
    readonly fetcher?: string;
    /** The most bytes that a file can have, unpacked. */
    readonly maxBytes?: number;
  };
  readonly messages: never;
  readonly requests: {
    /** Adds files. It is answered at once, and `status` events tell the rest. */
    readonly load: {
      readonly message: { readonly files: readonly AixmFile[] };
      readonly answer: void;
    };
    /** Takes a file away, also while it is loading. It is answered when nothing of it is left. */
    readonly remove: { readonly message: { readonly file: string }; readonly answer: void };
    /**
     * Hides a file or shows it again, with what it changes in others. It stays loaded. It is answered
     * when the layers have changed.
     */
    readonly show: {
      readonly message: { readonly file: string; readonly shown: boolean };
      readonly answer: void;
    };
    /**
     * Shows the state at a moment. Without a `date`, it is now again, and the map changes by itself. It
     * is answered when the layers have changed.
     */
    readonly date: { readonly message: { readonly date?: Date }; readonly answer: void };
    /** Says how far each file is, in the order in which they were added. */
    readonly status: {
      readonly message: Readonly<Record<never, never>>;
      readonly answer: readonly AixmFileStatus[];
    };
  };
  /** How far a file is: a few times each second while it is loading, and at the end. */
  readonly events: AixmFileStatus & { readonly type: "status" };
  readonly info: {
    /** What is at a pixel, the topmost first, without its geometry. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
