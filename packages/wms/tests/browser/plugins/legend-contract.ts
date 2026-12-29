import type { LegendRequest, PluginContract } from "@map-worker/core/plugin";

export interface LegendContract extends PluginContract {
  readonly options: {
    readonly name: string;
    /**
     * `answer` has a red symbol with a title and a wide blue one without; `none` leaves out the
     * method, and `empty` gives no entries.
     */
    readonly behavior?: "answer" | "none" | "empty" | "throw" | "hang" | "nonsense";
  };
  readonly requests: {
    /** What the plugin was asked last, and how often that was aborted. */
    readonly "legend:seen": {
      readonly message: object;
      readonly answer: { readonly request?: LegendRequest; readonly aborted: number };
    };
  };
}
