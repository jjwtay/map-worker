import type { InfoRequest, MapLayer, PluginContract, RenderRequest } from "@map-worker/core/plugin";

/** What the plugin was asked, so that a test can see it. */
export interface Seen {
  readonly id: string;
  readonly request: InfoRequest;
}

export interface PaintContract extends PluginContract {
  readonly options: readonly MapLayer[];
  readonly requests: {
    readonly "paint:seen": {
      readonly message: object;
      readonly answer: readonly RenderRequest[];
    };
    readonly "paint:layers": {
      readonly message: { readonly layers: readonly MapLayer[] };
      readonly answer: readonly RenderRequest[];
    };
  };
  readonly info: {
    readonly "application/x-seen": Seen;
    readonly "text/html": string;
  };
}
