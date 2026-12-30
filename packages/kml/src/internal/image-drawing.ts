/** Draws an image between four points. */
import type { Context } from "./canvas.js";
import type { Picture } from "./images.js";

export type Point = readonly [x: number, y: number];

/** The most parts in each direction that an image is cut into when its area is no parallelogram. */
const MOST_CELLS = 32;

/** Draws a part of an image so that its corners are at three points: a parallelogram. */
function drawSkewed(
  context: Context,
  picture: Picture,
  [left, top, width, height]: readonly [number, number, number, number],
  { nw, ne, sw }: { readonly nw: Point; readonly ne: Point; readonly sw: Point },
  more: number,
): void {
  const [a, b] = [(ne[0] - nw[0]) / width, (ne[1] - nw[1]) / width];
  const [c, d] = [(sw[0] - nw[0]) / height, (sw[1] - nw[1]) / height];
  const area = a * d - b * c;
  if (area === 0 || !Number.isFinite(area)) {
    return;
  }
  // Only what can be seen is drawn: far zoomed in, the whole image would be too large to be exact.
  const { width: canvasWidth, height: canvasHeight } = context.canvas;
  const seen = [
    [0, 0],
    [canvasWidth, 0],
    [0, canvasHeight],
    [canvasWidth, canvasHeight],
  ].map(([x = 0, y = 0]) => {
    const [dx, dy] = [x - nw[0], y - nw[1]];
    return [(d * dx - c * dy) / area, (a * dy - b * dx) / area] as const;
  });
  const range = (axis: 0 | 1, size: number, step: number): readonly [number, number] => {
    const values = seen.map((point) => point[axis]);
    const extra = more / Math.max(step, Number.EPSILON);
    return [
      Math.max(0, Math.floor(Math.min(...values)) - 2),
      Math.min(size + extra, Math.ceil(Math.max(...values)) + 2),
    ];
  };
  const [u0, u1] = range(0, width, Math.hypot(a, b));
  const [v0, v1] = range(1, height, Math.hypot(c, d));
  // A cell can go a little over its edge, but not over that of the image.
  const right = Math.min(u1, picture.width - left);
  const bottom = Math.min(v1, picture.height - top);
  if (right <= u0 || bottom <= v0) {
    return;
  }
  context.setTransform(a, b, c, d, nw[0] + a * u0 + c * v0, nw[1] + b * u0 + d * v0);
  const [w, h] = [right - u0, bottom - v0];
  context.drawImage(picture, left + u0, top + v0, w, h, 0, 0, w, h);
  context.resetTransform();
}

/** Draws an image between four points, from the lower left one counterclockwise. */
export function drawBetween(
  context: Context,
  picture: Picture,
  [sw, se, ne, nw]: readonly [Point, Point, Point, Point],
): void {
  const { width, height } = picture;
  // How far the area is from a parallelogram, which can be drawn in one go.
  const bent = Math.hypot(sw[0] + ne[0] - se[0] - nw[0], sw[1] + ne[1] - se[1] - nw[1]);
  if (bent < 0.5) {
    drawSkewed(context, picture, [0, 0, width, height], { nw, ne, sw }, 0);
    return;
  }
  const cells = Math.max(2, Math.min(MOST_CELLS, Math.ceil(Math.sqrt(bent))));
  const at = (u: number, v: number): Point => {
    const between = (axis: 0 | 1): number =>
      (1 - v) * ((1 - u) * nw[axis] + u * ne[axis]) + v * ((1 - u) * sw[axis] + u * se[axis]);
    return [between(0), between(1)];
  };
  const [w, h] = [width / cells, height / cells];
  for (let row = 0; row < cells; row += 1) {
    for (let column = 0; column < cells; column += 1) {
      const [u, v] = [column / cells, row / cells];
      const corners = { nw: at(u, v), ne: at(u + 1 / cells, v), sw: at(u, v + 1 / cells) };
      drawSkewed(context, picture, [column * w, row * h, w, h], corners, 1.5);
    }
  }
}
