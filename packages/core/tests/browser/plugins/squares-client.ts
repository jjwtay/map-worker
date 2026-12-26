import type { DrawAnswer, InfoAnswer, Protocol, ProtocolLink } from "@map-worker/core/protocol";

export interface SquaresOptions {
  readonly fails?: "init" | "layers" | "check";
}

export type SquareRequest =
  | { readonly type: "layers" }
  | { readonly type: "draw" | "ask"; readonly layer: string; readonly square: number };

/** The half on the page of the protocol in `squares.ts`. */
export interface SquaresClient {
  readonly link: ProtocolLink;
  readonly draw: (layer: string, square?: number) => Promise<DrawAnswer>;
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
    ask: async (layer, square = 0) =>
      (await link.request({ type: "ask", layer, square })) as InfoAnswer,
  }),
});
