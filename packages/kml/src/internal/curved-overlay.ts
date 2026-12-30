/**
 * Draws images on the ground on maps where meridians or parallels are curves, such as those of the
 * poles. Each pixel of the map gets its color from a canvas that is even in degrees. Drawing the image
 * in small pieces would need them to overlap, which can be seen when it is half transparent.
 */
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type DrawingView,
  fromDegrees,
  pixelsOf,
  projectionOf,
  toDegrees,
} from "@map-worker/toolkit/drawing";

import { canvasOf, type Context } from "./canvas.js";
import { drawBetween, type Point } from "./image-drawing.js";
import type { Picture } from "./images.js";
import { MapPlaces, type PixelArea, type Place } from "./map-places.js";
import type { Overlay } from "./overlay.js";

const AROUND = 360;
/** With more degrees than that in an image, all longitudes are taken. */
const NEARLY_AROUND = 300;
/** Pixels beside what is seen, for the colors between two pixels. */
const ROOM = 2;
/** In degrees, to see how large one is on the map. */
const STEP = 1e-4;
/** The most pixels of the even canvas, for each of the image. */
const MOST = 4;

/** A canvas that is even in degrees, with an image as far as it can be seen. */
interface Even {
  readonly context: Context;
  /** The longitude at its left side, and the latitude at its top. */
  readonly west: number;
  readonly north: number;
  /** How many pixels a degree has. */
  readonly perLongitude: number;
  readonly perLatitude: number;
}

/** The box around the corners, in degrees. */
function boxOf({ corners }: Overlay): BoundingBox {
  const [x, y] = [corners.map(([longitude]) => longitude), corners.map(([, latitude]) => latitude)];
  return [
    Math.min(...x),
    Math.max(-90, Math.min(...y)),
    Math.max(...x),
    Math.min(90, Math.max(...y)),
  ];
}

const clamp = (value: number, most: number): number => Math.max(0, Math.min(most, value));

/** The part of an image that a box of degrees is in, or `undefined` when it is outside of it. */
function areaOf(view: DrawingView, box: BoundingBox): PixelArea | undefined {
  const projection = projectionOf(view);
  const { width, height } = view;
  if (projection.isRepeated) {
    // It can be there several times.
    return { x: 0, y: 0, width, height };
  }
  const [west, south, east, north] = view.bbox;
  const [left, bottom, right, top] = fromDegrees(projection, box, 0);
  const x = clamp(Math.floor(((left - west) * width) / (east - west)) - 1, width);
  const y = clamp(Math.floor(((north - top) * height) / (north - south)) - 1, height);
  const toX = clamp(Math.ceil(((right - west) * width) / (east - west)) + 1, width);
  const toY = clamp(Math.ceil(((north - bottom) * height) / (north - south)) + 1, height);
  return toX <= x || toY <= y ? undefined : { x, y, width: toX - x, height: toY - y };
}

/** From which longitude to which the map shows something. All of them begin at `first`. */
function longitudesIn(places: MapPlaces, some: readonly Place[], first: number): Point {
  const [[middle] = [0]] = some.slice(some.length / 2);
  const beside = some.map(([longitude]) => {
    const turns = (longitude - middle) / AROUND;
    return (turns - Math.round(turns)) * AROUND;
  });
  const [least, most] = beside.reduce<Point>(
    ([low, high], value) => [Math.min(low, value), Math.max(high, value)],
    [0, 0],
  );
  return places.hasPole || most - least > NEARLY_AROUND
    ? [first, first + AROUND]
    : [middle + least, middle + most];
}

/** How many pixels of the map a degree of longitude and one of latitude has, where it has the most. */
function densityOf(view: DrawingView, some: readonly Place[]): Point {
  const toPixel = pixelsOf(view);
  let [perLongitude, perLatitude] = [0, 0];
  // Some of them are enough, since it changes slowly.
  const skip = Math.max(1, Math.floor(some.length / 200));
  for (let index = 0; index < some.length; index += skip) {
    const [longitude, latitude] = some[index] ?? [0, 0];
    const [x, y] = toPixel(longitude, latitude);
    const to = (moreLongitude: number, moreLatitude: number): number => {
      const [toX, toY] = toPixel(longitude + moreLongitude, latitude + moreLatitude);
      const length = Math.hypot(toX - x, toY - y) / STEP;
      return Number.isFinite(length) ? length : 0;
    };
    // At the edge of a map, one side can be far away. A pole has only one side.
    perLongitude = Math.max(perLongitude, Math.min(to(-STEP, 0), to(STEP, 0)));
    perLatitude = Math.max(perLatitude, to(0, latitude > 0 ? -STEP : STEP));
  }
  return [perLongitude, perLatitude];
}

/** Draws what can be seen of an overlay, or its color, on a canvas that is even in degrees. */
function evenOf(
  view: DrawingView,
  area: PixelArea,
  places: MapPlaces,
  overlay: Overlay,
  picture: Picture | undefined,
): Even | undefined {
  const [west, south, east, north] = boxOf(overlay);
  const some = places.some;
  if (some.length === 0) {
    return undefined;
  }
  const [first, last] = longitudesIn(places, some, west);
  const [, lowest, , highest] = toDegrees(projectionOf(view), view.bbox, 0);
  const [bottom, top] = [Math.max(south, lowest), Math.min(north, highest)];
  const turns: number[] = [];
  for (let turn = Math.ceil((first - east) / AROUND); west + turn * AROUND <= last; turn += 1) {
    turns.push(turn);
  }
  const [firstTurn, lastTurn] = [turns.at(0), turns.at(-1)];
  if (firstTurn === undefined || lastTurn === undefined || top < bottom) {
    return undefined;
  }
  const left = Math.max(first, west + firstTurn * AROUND);
  const right = Math.min(last, east + lastTurn * AROUND);
  const shown = some.filter(([longitude, latitude]) => {
    const beside = (longitude - west) / AROUND;
    const isBeside = (beside - Math.floor(beside)) * AROUND > east - west;
    return !isBeside && latitude >= south && latitude <= north;
  });
  // A small image can be between them.
  const [dense, denseLatitude] = densityOf(view, shown.length > 0 ? shown : some);
  const wanted = (right - left) * dense * (top - bottom) * denseLatitude;
  const share = Math.min(1, Math.sqrt((MOST * area.width * area.height) / wanted));
  // An image all around the earth ends on a whole pixel, where it goes on without a gap.
  const perLongitude = Math.max(1, Math.ceil(dense * share * AROUND)) / AROUND;
  const perLatitude = Math.max(denseLatitude * share, 1 / AROUND);
  const from = Math.floor((left - west) * perLongitude) - ROOM;
  const columns = Math.ceil((right - west) * perLongitude) + ROOM - from;
  const rows = Math.ceil((top - bottom) * perLatitude) + 2 * ROOM;
  const origin = { west: west + from / perLongitude, north: top + ROOM / perLatitude };
  const context = canvasOf(columns, rows, { willReadFrequently: true });
  context.imageSmoothingQuality = "high";
  // One more on each side, for the room beside an image all around the earth.
  for (let turn = firstTurn - 1; turn <= lastTurn + 1; turn += 1) {
    const [sw, se, ne, nw] = overlay.corners.map(([longitude, latitude]): Point => [
      (longitude + turn * AROUND - origin.west) * perLongitude,
      (origin.north - latitude) * perLatitude,
    ]);
    if (sw === undefined || se === undefined || ne === undefined || nw === undefined) {
      continue;
    }
    if (picture === undefined) {
      context.fillStyle = overlay.color;
      context.beginPath();
      [sw, se, ne, nw].forEach((point) => context.lineTo(...point));
      context.fill();
    } else {
      drawBetween(context, picture, [sw, se, ne, nw]);
    }
  }
  return { context, ...origin, perLongitude, perLatitude };
}

/** Draws an overlay with its image, or with its color when it has none. */
export function drawCurved(
  context: Context,
  view: DrawingView,
  overlay: Overlay,
  picture: Picture | undefined,
): void {
  const area = areaOf(view, boxOf(overlay));
  if (area === undefined) {
    return;
  }
  const places = new MapPlaces(view, area);
  const even = evenOf(view, area, places, overlay, picture);
  if (even === undefined) {
    return;
  }
  const { west, north, perLongitude, perLatitude } = even;
  const { width: columns, height: rows } = even.context.canvas;
  const { data: from } = even.context.getImageData(0, 0, columns, rows);
  const image = new ImageData(area.width, area.height);
  const { data: to } = image;
  places.each(boxOf(overlay), (column, row, longitude, latitude) => {
    // From the second pixel on, since each needs the one beside it.
    const beside = (longitude - west - 1 / perLongitude) / AROUND;
    const x = (beside - Math.floor(beside)) * AROUND * perLongitude + 0.5;
    const y = (north - latitude) * perLatitude - 0.5;
    const [left, top] = [Math.floor(x), Math.floor(y)];
    if (left < 0 || top < 0 || left + 1 >= columns || top + 1 >= rows) {
      return;
    }
    const [u, v] = [x - left, y - top];
    const at = 4 * (top * columns + left);
    let [red, green, blue, opacity] = [0, 0, 0, 0];
    for (let corner = 0; corner < 4; corner += 1) {
      const [isRight, isBelow] = [corner % 2 === 1, corner > 1];
      const pixel = at + (isRight ? 4 : 0) + (isBelow ? 4 * columns : 0);
      // A color counts as much as can be seen of it.
      const part = (from[pixel + 3] ?? 0) * (isRight ? u : 1 - u) * (isBelow ? v : 1 - v);
      red += part * (from[pixel] ?? 0);
      green += part * (from[pixel + 1] ?? 0);
      blue += part * (from[pixel + 2] ?? 0);
      opacity += part;
    }
    if (opacity > 0) {
      const into = 4 * (row * area.width + column);
      to[into] = red / opacity;
      to[into + 1] = green / opacity;
      to[into + 2] = blue / opacity;
      to[into + 3] = opacity;
    }
  });
  const drawn = canvasOf(area.width, area.height);
  drawn.putImageData(image, 0, 0);
  context.save();
  context.globalAlpha = overlay.opacity;
  context.drawImage(drawn.canvas, area.x, area.y);
  context.restore();
}
