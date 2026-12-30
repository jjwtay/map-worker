/** Draws the icons of points, and finds those at a pixel. */
import { yieldToMessages } from "@map-worker/core/plugin";
import { CLICK_TOLERANCE, type DrawingView, pixelsOf, walkWkb } from "@map-worker/toolkit/drawing";
import type { Shape } from "@map-worker/toolkit/store";

import type { Icon } from "./icon.js";
import type { Picture } from "./images.js";
import { canvasOf, type Context } from "./overlay-drawing.js";

/** How many icons to draw before looking whether anybody still waits for them. */
const CHUNK = 1000;

/** An icon as it is on the map, in its size and color, to be drawn many times. */
export interface Stamp {
  readonly canvas: OffscreenCanvas;
  /** What of it is at the point. */
  readonly x: number;
  readonly y: number;
}

/** Gives the stamp for a place, in degrees. It is another one where north is not up. */
export type StampAt = (longitude: number, latitude: number) => Stamp | undefined;

const place = (value: number, units: string, length: number): number =>
  units === "fraction" ? value * length : units === "pixels" ? value : length - value;

/** Makes a stamp. The pixels of a hot spot are those of the image, from its lower left corner. */
export function stampOf(icon: Icon, picture: Picture, pixelRatio: number): Stamp {
  const { size, heading, color, opacity, hotSpot = {}, part } = icon;
  const { w, h } = part ?? { w: picture.width, h: picture.height };
  const [left, top] = part === undefined ? [0, 0] : [part.x, picture.height - part.y - h];
  const scale = (size * pixelRatio) / Math.max(w, h);
  const isMiddle = icon.hotSpot === undefined;
  const { x = 1, y = 1, xunits = "fraction", yunits = "fraction" } = hotSpot;
  const spotX = isMiddle ? w / 2 : place(x, xunits, w);
  const spotY = isMiddle ? h / 2 : h - place(y, yunits, h);

  const [width, height] = [w * scale, h * scale];
  const angle = (heading * Math.PI) / 180;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const corners = [
    [0, 0],
    [width, 0],
    [0, height],
    [width, height],
  ].map(([cornerX = 0, cornerY = 0]) => {
    const [dx, dy] = [cornerX - spotX * scale, cornerY - spotY * scale];
    return [dx * cos - dy * sin, dx * sin + dy * cos] as const;
  });
  const [xs, ys] = [corners.map((corner) => corner[0]), corners.map((corner) => corner[1])];
  // One more on each side, for the soft edge.
  const [atX, atY] = [1 - Math.floor(Math.min(...xs)), 1 - Math.floor(Math.min(...ys))];
  const context = canvasOf(
    Math.max(1, Math.ceil(Math.max(...xs)) + atX + 1),
    Math.max(1, Math.ceil(Math.max(...ys)) + atY + 1),
  );
  const drawImage = (): void => {
    context.save();
    context.translate(atX, atY);
    context.rotate(angle);
    context.imageSmoothingQuality = "high";
    context.drawImage(picture, left, top, w, h, -spotX * scale, -spotY * scale, width, height);
    context.restore();
  };
  context.globalAlpha = opacity;
  drawImage();
  if (color !== "rgb(255 255 255)") {
    const { width: all, height: high } = context.canvas;
    context.globalAlpha = 1;
    context.globalCompositeOperation = "multiply";
    context.fillStyle = color;
    context.fillRect(0, 0, all, high);
    // The color is only wanted where the image is, and as transparent as that.
    context.globalCompositeOperation = "destination-in";
    context.globalAlpha = opacity;
    drawImage();
  }
  return { canvas: context.canvas, x: atX, y: atY };
}

/** Goes through the points of a shape, with where the upper left corner of their stamp is in the image. */
function eachStamp(
  { wkb, rule = -1 }: Shape,
  stamps: ReadonlyMap<number, StampAt>,
  view: DrawingView,
  visit: (canvas: OffscreenCanvas, left: number, top: number) => void,
): void {
  const stampAt = stamps.get(rule);
  if (stampAt === undefined) {
    return;
  }
  const toPixel = pixelsOf(view);
  walkWkb(wkb, {
    point: (longitude, latitude) => {
      const stamp = stampAt(longitude, latitude);
      if (stamp !== undefined) {
        const [x, y] = toPixel(longitude, latitude);
        // On whole pixels it is as sharp as the stamp.
        visit(stamp.canvas, Math.round(x) - stamp.x, Math.round(y) - stamp.y);
      }
    },
    begin: () => {},
    lineTo: () => {},
    close: () => {},
  });
}

/** Draws the points that have a stamp, by the numbers of their looks. */
export async function drawIcons(
  context: Context,
  view: DrawingView,
  points: readonly Shape[],
  stamps: ReadonlyMap<number, StampAt>,
  signal: AbortSignal,
): Promise<void> {
  for (const [index, point] of points.entries()) {
    if (index > 0 && index % CHUNK === 0) {
      await yieldToMessages();
      signal.throwIfAborted();
    }
    eachStamp(point, stamps, view, (canvas, left, top) => context.drawImage(canvas, left, top));
  }
}

/** The ids of the points whose icon is at a pixel, or very near to it, the topmost first. */
export function iconsAt(
  points: readonly Shape[],
  stamps: ReadonlyMap<number, StampAt>,
  view: DrawingView,
  { i, j, count }: { readonly i: number; readonly j: number; readonly count: number },
): readonly string[] {
  const near = Math.ceil(CLICK_TOLERANCE * view.pixelRatio);
  const size = 2 * near + 1;
  const context = canvasOf(size, size, { willReadFrequently: true });
  const found: string[] = [];
  for (const point of points.toReversed()) {
    if (found.length >= count) {
      break;
    }
    let isHit = false;
    eachStamp(point, stamps, view, (canvas, x, y) => {
      const [left, top] = [x - (i - near), y - (j - near)];
      const isNear =
        left < size && top < size && left + canvas.width > 0 && top + canvas.height > 0;
      if (!isHit && isNear) {
        context.clearRect(0, 0, size, size);
        context.drawImage(canvas, left, top);
        const { data } = context.getImageData(0, 0, size, size);
        isHit = data.some((value, index) => index % 4 === 3 && value > 0);
      }
    });
    if (isHit) {
      found.push(point.id);
    }
  }
  return found;
}
