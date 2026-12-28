import type { DrawAnswer, InfoAnswer, Protocol, ProtocolLink } from "@map-worker/core/protocol";

export interface SquaresOptions {
  readonly fails?: "init" | "layers" | "check";
}

export type SquareRequest =
  | { readonly type: "layers" }
  | { readonly type: "later"; readonly layer: string; readonly squares: readonly number[] }
  | { readonly type: "drop" }
  | { readonly type: "draw" | "ask"; readonly layer: string; readonly square: number };

/** The half on the page of the protocol in `squares.ts`. */
export interface SquaresClient {
  readonly link: ProtocolLink;
  readonly draw: (layer: string, square?: number) => Promise<DrawAnswer>;
  /** Draws squares when there is time, and drops those that were given before on request. */
  readonly later: (layer: string, ...squares: readonly number[]) => Promise<void>;
  readonly drop: () => Promise<void>;
  readonly ask: (layer: string, square?: number) => Promise<InfoAnswer>;
}

export const squares = (url: string, options: SquaresOptions = {}): Protocol<SquaresClient> => ({
  url,
  options,
  connect: (link) => ({
    link,
    // The server always answers so.
    draw: async (layer, square = 0) =>
      (await link.request({ type: "draw", layer, square })) as DrawAnswer,
    later: async (layer, ...numbers) => {
      await link.request({ type: "later", layer, squares: numbers });
    },
    drop: async () => {
      await link.request({ type: "drop" });
    },
    ask: async (layer, square = 0) =>
      (await link.request({ type: "ask", layer, square })) as InfoAnswer,
  }),
});
