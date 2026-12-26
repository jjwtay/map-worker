import type { PluginContract } from "@map-worker/core/plugin";

export interface PaintContract extends PluginContract {
  readonly options: { readonly names: readonly string[] };
  readonly messages: { readonly type: "paint:again" };
  readonly requests: {
    readonly "paint:count": { readonly message: object; readonly answer: number };
    readonly "paint:names": {
      readonly message: { readonly names: readonly string[] };
      readonly answer: number;
    };
  };
  readonly info: { readonly "text/plain": string };
}
