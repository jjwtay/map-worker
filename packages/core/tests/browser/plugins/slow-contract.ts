import type { PluginContract } from "@map-worker/core/plugin";

/** What happens to the square with a number. It is an event, since a request would stop others. */
export interface SlowEvent {
  readonly type: "begin" | "end" | "stopped";
  readonly square: number;
  /** What the plugin was told when it began. */
  readonly isAhead?: boolean;
}

export interface SlowContract extends PluginContract {
  /** How long an image takes. */
  readonly options: { readonly milliseconds: number };
  readonly messages: { readonly type: "slow:again" };
  readonly requests: never;
  readonly events: SlowEvent;
}
