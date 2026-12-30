/** What all painters need of a canvas. */
import type { Position } from "../projection-types.js";
import { projectionOf } from "./projection.js";
import type { DrawingView } from "./view.js";

export type Context = OffscreenCanvasRenderingContext2D;

/** Gives the function from a longitude and latitude to the pixels of an image. */
export function pixelsOf(view: DrawingView): (longitude: number, latitude: number) => Position {
  const {
    bbox: [west, south, east, north],
    width,
    height,
  } = view;
  const { project } = projectionOf(view);
  return (longitude, latitude) => {
    const [x, y] = project(longitude, latitude);
    return [((x - west) * width) / (east - west), ((north - y) * height) / (north - south)];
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
