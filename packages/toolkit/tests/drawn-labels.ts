/** Draws texts as an application does that has nothing but the data. */
import type { BoundingBox, PlacedLabel } from "@map-worker/core/plugin";

/** An image in degrees, which needs no projection here. */
interface Image {
  readonly bbox: BoundingBox;
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

/** Draws an image, and each text at the place that was chosen for it, on a canvas of its own. */
export function drawAsOthers(
  image: OffscreenCanvas,
  labels: readonly PlacedLabel[],
  { bbox: [west, south, east, north], width, height, pixelRatio }: Image,
): OffscreenCanvas {
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) {
    throw new Error("no context");
  }
  context.drawImage(image, 0, 0);
  for (const { text, font, lineHeight, color, halo, spots, chosen } of labels) {
    const spot = chosen === undefined ? undefined : spots[chosen];
    if (spot === undefined) {
      continue;
    }
    const x = ((spot.at[0] - west) / (east - west)) * width + spot.x * pixelRatio;
    const y = ((north - spot.at[1]) / (north - south)) * height + spot.y * pixelRatio;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, x, y);
    Object.assign(context, { font, textAlign: "center", textBaseline: "middle" });
    const lines = text.split("\n");
    const top = (-(lines.length - 1) / 2) * lineHeight;
    if (halo !== undefined) {
      Object.assign(context, { strokeStyle: halo.color, lineWidth: halo.width, lineJoin: "round" });
      lines.forEach((line, index) => context.strokeText(line, 0, top + index * lineHeight));
    }
    context.fillStyle = color;
    lines.forEach((line, index) => context.fillText(line, 0, top + index * lineHeight));
  }
  return context.canvas;
}

/** All of its pixels, which are fast to compare. */
export function pixelsOf(canvas: OffscreenCanvas): string {
  const { width, height } = canvas;
  return String(canvas.getContext("2d")?.getImageData(0, 0, width, height).data);
}
