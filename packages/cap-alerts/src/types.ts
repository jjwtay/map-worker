/** Shared public types of @map-worker/cap-alerts. */
import type { PluginContract } from "@map-worker/core/plugin";
import type { FoundFeature } from "@map-worker/features";

/** A layer with the alerts of a feed. */
export interface CapAlertsLayer {
  /** The name of the layer. No two layers in a worker have the same. */
  readonly name: string;
  /**
   * The title for people.
   *
   * @defaultValue The name.
   */
  readonly title?: string;
  /**
   * The address of a list of alerts, as Atom or RSS, such as
   * `https://api.weather.gov/alerts/active.atom`. It has to have **all** alerts that are in force: one
   * that is not in it is not shown.
   */
  readonly feed: string;
  /**
   * The languages that are wanted, the best one first, such as `["fr", "en"]`, for agencies that have
   * several.
   *
   * @defaultValue None: the one that each alert has first.
   */
  readonly languages?: readonly string[];
  /**
   * The shapes for areas that only have a code, as the address of a GeoJSON file for **one** kind of
   * code, such as `{ UGC: "/us-zones.json" }`. The `id` of each feature is the code. The file is loaded
   * once, when an alert needs it, and never through the `proxy` or the `fetcher`.
   *
   * @defaultValue None: such areas are not on the map.
   */
  readonly shapes?: Readonly<Record<string, string>>;
}

/** How the loading of a layer goes. */
export type CapAlertsStatus =
  | {
      /** The first loading is not done. Alerts are shown as they come. */
      readonly type: "loading";
      /** How many alerts there are to show so far. */
      readonly alerts: number;
      /** How many are still to be loaded. Not there while the feed itself is loaded. */
      readonly missing?: number;
    }
  | {
      readonly type: "loaded";
      /** When it was loaded, as in `2026-12-28T12:00:00.000Z`. */
      readonly loadedAt: string;
      /** How many areas of alerts in force there are. An alert can have several. */
      readonly alerts: number;
      /** How many of them have no shape, and **are not on the map**. WFS has them. */
      readonly withoutShape: number;
      /** How many alerts could not be loaded or read, and **are missing**. */
      readonly problems: number;
      /** Why the file with the shapes cannot be used, for people. Not there when it can be. */
      readonly shapesProblem?: string;
    }
  | {
      /** The layer keeps the alerts from before that are not over, so **new ones are missing**. */
      readonly type: "failed";
      /** Why, for people. */
      readonly message: string;
      /** When the alerts were loaded that the layer still has. Not there when that never worked. */
      readonly loadedAt?: string;
      /** How many areas of alerts in force there still are. */
      readonly alerts: number;
      /** How many of them have no shape, and **are not on the map**. */
      readonly withoutShape: number;
      /** When it is tried again. */
      readonly retryAt: string;
    };

/**
 * The default export of a module that downloads the feed and the alerts, such as through a proxy with a
 * login. It runs in the worker, and gets complete addresses.
 */
export type CapAlertsFetcher = (
  url: string,
  init: { readonly signal: AbortSignal },
) => Promise<Response>;

/** The options as the worker gets them. `capAlerts` makes them, with complete URLs. */
export interface CapAlertsWorkerOptions {
  readonly layers: readonly CapAlertsLayer[];
  /** The address of a proxy, with `{url}` where the link goes. */
  readonly proxy?: string;
  /** The complete URL of a module whose default export is a {@link CapAlertsFetcher}. */
  readonly fetcher?: string;
  readonly refreshMinutes?: number;
}

/** What the plugin and the page say to each other. */
export interface CapAlertsContract extends PluginContract {
  readonly options: CapAlertsWorkerOptions;
  readonly messages: never;
  readonly requests: {
    /** Says how the loading of a layer goes. */
    readonly status: {
      readonly message: { readonly layer: string };
      readonly answer: CapAlertsStatus;
    };
    /**
     * Loads a layer now, or all of them. One that was loaded less than a minute ago is not loaded
     * again. It is answered when that is done, also when it failed.
     */
    readonly refresh: { readonly message: { readonly layer?: string }; readonly answer: void };
  };
  readonly events: {
    /** A layer was loaded, could not be loaded, or shows others since some are over. */
    readonly type: "status";
    readonly layer: string;
    readonly status: CapAlertsStatus;
  };
  readonly info: {
    /** The alerts at a pixel, the topmost first. */
    readonly "application/geo+json": {
      readonly type: "FeatureCollection";
      readonly features: readonly FoundFeature[];
    };
  };
}
