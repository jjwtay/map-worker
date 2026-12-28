/** Shared public types of @map-worker/avwx. */
import type { PluginContract } from "@map-worker/core/plugin";
import type { FoundFeature } from "@map-worker/features";

/**
 * What the plugin can show: `sigmet` is all SIGMETs of the world, `gairmet` the G-AIRMETs of the
 * contiguous United States, as they are now, `pirep` the reports of aircraft, and `metar` the weather
 * at airports.
 */
export type AvwxProduct = "sigmet" | "gairmet" | "pirep" | "metar";

/** What the layers of all products have. */
export interface AvwxLayerNames {
  /**
   * The name of the layer. No two layers in a worker have the same.
   *
   * @defaultValue That of the product.
   */
  readonly name?: string;
  /**
   * The title for people.
   *
   * @defaultValue That of the product, in English.
   */
  readonly title?: string;
}

/** A layer of areas. */
export interface AvwxAreaLayer extends AvwxLayerNames {
  readonly product: "sigmet" | "gairmet";
}

/** A layer of reports of aircraft. */
export interface AvwxPirepLayer extends AvwxLayerNames {
  readonly product: "pirep";
  /**
   * Whether it also has those of neither turbulence nor icing. Most are of airliners over the oceans,
   * and only have wind and temperature. Urgent ones are always there.
   *
   * @defaultValue `false`
   */
  readonly plainReports?: boolean;
}

/** A layer of station plots. */
export interface AvwxMetarLayer extends AvwxLayerNames {
  readonly product: "metar";
  /**
   * The units of the plots: `us` has Fahrenheit, miles and inches, `aviation` has Celsius, miles and
   * inches, and `metric` has Celsius, kilometers and hectopascals. The properties always have those of
   * their names.
   *
   * @defaultValue `us`
   */
  readonly units?: "us" | "aviation" | "metric";
}

/** A layer with the reports of a product. */
export type AvwxLayer = AvwxAreaLayer | AvwxPirepLayer | AvwxMetarLayer;

/** How the loading of a layer goes. */
export type AvwxStatus =
  | {
      /** Nothing was loaded yet. */
      readonly type: "loading";
    }
  | {
      readonly type: "loaded";
      /** When it was loaded, as in `2026-12-28T12:00:00.000Z`. */
      readonly loadedAt: string;
      /** How many reports the layer shows. */
      readonly reports: number;
      /** How many reports, or parts of them, could not be read. */
      readonly problems: number;
    }
  | {
      /** The layer keeps the reports from before that are not over, so **they can be old**. */
      readonly type: "failed";
      /** Why, for people. */
      readonly message: string;
      /** When the reports were loaded that the layer still has. Not there when that never worked. */
      readonly loadedAt?: string;
      /** How many reports the layer still shows. */
      readonly reports: number;
      /** When it is tried again. */
      readonly retryAt: string;
    };

/**
 * The default export of a module that downloads the weather, such as through a proxy with a login. It
 * runs in the worker, and gets complete addresses.
 */
export type AvwxFetcher = (
  url: string,
  init: { readonly signal: AbortSignal },
) => Promise<Response>;

/** The options as the worker gets them. `avwx` makes them, with complete URLs. */
export interface AvwxWorkerOptions {
  readonly layers: readonly (AvwxProduct | AvwxLayer)[];
  /** The address of a proxy, with `{url}` where the link goes. */
  readonly proxy?: string;
  /** The complete URL of a module whose default export is an {@link AvwxFetcher}. */
  readonly fetcher?: string;
  /** The complete URL of a server that has the files in place of the Aviation Weather Center. */
  readonly base?: string;
  readonly refreshMinutes?: number;
}

/** What the plugin and the page say to each other. */
export interface AvwxContract extends PluginContract {
  readonly options: AvwxWorkerOptions;
  readonly messages: never;
  readonly requests: {
    /** Says how the loading of a layer goes. */
    readonly status: { readonly message: { readonly layer: string }; readonly answer: AvwxStatus };
    /**
     * Loads a layer now, or all of them. One that was loaded less than a minute ago is not loaded
     * again, since there is nothing new. It is answered when that is done, also when it failed.
     */
    readonly refresh: { readonly message: { readonly layer?: string }; readonly answer: void };
  };
  readonly events: {
    /** A layer was loaded, could not be loaded, or shows others since some began or are over. */
    readonly type: "status";
    readonly layer: string;
    readonly status: AvwxStatus;
  };
  readonly info: {
    /** The reports at a pixel, the topmost first. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
