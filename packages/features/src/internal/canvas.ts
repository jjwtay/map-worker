/** What all painters need of a canvas. */
import { projectionOf } from "./projection.js";
import type { DrawingView } from "./renderer.js";

export type Context = OffscreenCanvasRenderingContext2D;

/** Gives the functions from degrees to the pixels of an image. */
export function pixelsOf({ crs, bbox: [west, south, east, north], width, height }: DrawingView): {
  readonly toX: (longitude: number) => number;
  readonly toY: (latitude: number) => number;
} {
  const projection = projectionOf(crs);
  return {
    toX: (longitude) => ((projection.x(longitude) - west) * width) / (east - west),
    toY: (latitude) => ((north - projection.y(latitude)) * height) / (north - south),
  };
}

/** Makes a canvas of a size, whose lines have round ends and corners. */
export function contextOf(width: number, height: number): Context {
  const context = new OffscreenCanvas(width, height).getContext("2d");
  if (context === null) {
    throw new Error("the browser gives no canvas to draw on");
  }
  context.lineJoin = "round";
  context.lineCap = "round";
  return context;
}
