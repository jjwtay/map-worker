/** What the symbols of a layer mean, with the text as text of the page. */
import type { LegendPart, WmsClient } from "@map-worker/wms";

/** The size of a symbol in pixels of the page. */
const SIZE = 24;

function rowOf({ title = "", image }: LegendPart): HTMLLIElement {
  const [row, canvas] = [document.createElement("li"), document.createElement("canvas")];
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.style.width = `${SIZE}px`;
  canvas.getContext("2d")?.drawImage(image, 0, 0);
  image.close();
  row.append(canvas, title);
  return row;
}

/** Makes the legend of a style of a layer, which opens with a click. */
export async function legendOf(
  client: WmsClient,
  layer: string,
  style = "",
): Promise<HTMLDetailsElement> {
  const pixelRatio = window.devicePixelRatio;
  // In pixels of the image, as for `getMap`.
  const size = Math.round(SIZE * pixelRatio);
  const { entries } = await client.getLegendGraphic({
    layer,
    style,
    output: "entries",
    width: size,
    height: size,
    pixelRatio,
  });
  const [details, summary, list] = [
    document.createElement("details"),
    document.createElement("summary"),
    document.createElement("ul"),
  ];
  summary.textContent = "Legend";
  list.append(...entries.map(rowOf));
  // Symbols without a text are beside each other.
  list.classList.toggle(
    "plain",
    entries.every(({ title }) => title === undefined),
  );
  details.append(summary, list);
  return details;
}
