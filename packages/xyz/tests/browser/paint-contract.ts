import type { PluginContract, RenderRequest } from "@map-worker/core/plugin";

export interface PaintContract extends PluginContract {
  /** By the name of a layer, its CRSs. */
  readonly options: Readonly<Record<string, readonly string[]>>;
  readonly requests: {
    readonly "paint:seen": {
      readonly message: object;
      readonly answer: readonly RenderRequest[];
    };
    readonly "paint:layers": {
      readonly message: { readonly layers: PaintContract["options"] };
      readonly answer: readonly RenderRequest[];
    };
  };
}
