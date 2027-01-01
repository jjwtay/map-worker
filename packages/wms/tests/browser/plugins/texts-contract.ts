import type { LabelRequest, PluginContract, RenderRequest } from "@map-worker/core/plugin";

export interface TextsContract extends PluginContract {
  readonly options: {
    readonly name: string;
    /** `answer` has two texts; `none` leaves out the method, and `empty` gives no texts. */
    readonly behavior?: "answer" | "none" | "empty" | "throw" | "hang" | "uncloneable";
  };
  readonly requests: {
    /** What the plugin was asked, and how often a question for texts was aborted. */
    readonly "texts:seen": {
      readonly message: object;
      readonly answer: {
        readonly drawn: readonly RenderRequest[];
        readonly asked: readonly LabelRequest[];
        readonly aborted: number;
      };
    };
  };
  readonly info: { readonly "application/x-seen": object };
}
