/** What the symbols of a layer mean, with the text as text of the page. */
import type { LegendPart, WmsClient } from "@map-worker/wms";

import { element } from "./element.js";

export interface LegendOptions {
  readonly layer: string;
  /** Without it, it is the default style of the layer. */
  readonly style?: string;
  /** The size of a symbol, in pixels of the page. */
  readonly size?: number;
}

function rowOf({ title = "", image }: LegendPart, size: number): HTMLLIElement {
  const canvas = element("canvas", { width: image.width, height: image.height });
  canvas.style.width = `${size}px`;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  image.close();
  return element("li", {}, canvas, title);
}

/** Makes the legend of a layer, which opens with a click. */
export async function legendOf(
  client: WmsClient,
  { layer, style = "", size = 24 }: LegendOptions,
): Promise<HTMLDetailsElement> {
  const pixelRatio = window.devicePixelRatio;
  // In pixels of the image, as for `getMap`.
  const pixels = Math.round(size * pixelRatio);
  const { entries } = await client.getLegendGraphic({
    layer,
    style,
    output: "entries",
    width: pixels,
    height: pixels,
    pixelRatio,
  });
  const list = element("ul", {}, ...entries.map((entry) => rowOf(entry, size)));
  // Symbols without a text are beside each other.
  list.classList.toggle(
    "plain",
    entries.every(({ title }) => title === undefined),
  );
  return element("details", { className: "legend" }, element("summary", {}, "Legend"), list);
}
