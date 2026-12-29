import type { FeatureStyle } from "../style-types.js";

/** A style with all that it leaves out. */
export type Look = Required<FeatureStyle>;

/** Makes a style complete, with the defaults of {@link FeatureStyle}. */
export function lookOf({
  fill = "#3388ff66",
  stroke = "#3388ff",
  strokeWidth = 1.5,
  pointRadius = 5,
}: FeatureStyle = {}): Look {
  return { fill, stroke, strokeWidth, pointRadius };
}

/** How far a shape can reach past its geometry, in pixels of the page. */
export function reachOf({ stroke, strokeWidth, pointRadius }: Look): number {
  // One more, for the soft edge.
  return pointRadius + (stroke === "none" ? 0 : strokeWidth / 2) + 1;
}
