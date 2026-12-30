/** Makes the canvases that icons and images on the ground are drawn on. */

export type Context = OffscreenCanvasRenderingContext2D;

export function canvasOf(
  width: number,
  height: number,
  settings?: CanvasRenderingContext2DSettings,
): Context {
  const context = new OffscreenCanvas(width, height).getContext("2d", settings);
  if (context === null) {
    throw new Error("The browser gives no canvas to draw on");
  }
  return context;
}
