import type { PluginContract } from "@map-worker/core/plugin";

export interface FormsContract extends PluginContract {
  readonly options: { readonly name: string };
}
