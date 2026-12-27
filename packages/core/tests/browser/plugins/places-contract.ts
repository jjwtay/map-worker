import type { PluginContract } from "@map-worker/core/plugin";

export interface PlacesContract extends PluginContract {
  readonly options: {
    /** The name of the layer. */
    readonly name: string;
    readonly readOnly?: boolean;
  };
  readonly messages: never;
  readonly requests: {
    /** What the plugin was asked, and whether that was stopped. */
    readonly "places:calls": { readonly message: object; readonly answer: readonly string[] };
  };
}
