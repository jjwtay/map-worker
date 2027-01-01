import { Proj4Projection } from "@mapez/mapi-proj4";
import { type DrawingView, pixelsOf, projectionFrom } from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

import { canvasOf } from "../../src/internal/canvas.ts";
import { drawCurved } from "../../src/internal/curved-overlay.ts";
import { drawOutline } from "../../src/internal/overlay-drawing.ts";
import type { Corner, Corners } from "../../src/internal/overlay.ts";

const SIZE = 256;
const [RED, GREEN, BLUE, YELLOW] = [
  [255, 0, 0, 255],
  [0, 255, 0, 255],
  [0, 0, 255, 255],
  [255, 255, 0, 255],
] as const;
const COLORS = [RED, GREEN, BLUE, YELLOW] as const;
const NOTHING = [0, 0, 0, 0];

/** An image with another color in each quarter, from the upper left one row by row. */
function quarters(): OffscreenCanvas {
  const context = canvasOf(64, 64);
  for (const [index, [red, green, blue]] of COLORS.entries()) {
    context.fillStyle = `rgb(${red} ${green} ${blue})`;
    context.fillRect(32 * (index % 2), index > 1 ? 32 : 0, 32, 32);
  }
  return context.canvas;
}

const boxOf = (west: number, south: number, east: number, north: number): Corners => [
  [west, south],
  [east, south],
  [east, north],
  [west, north],
];

/** Draws an image between four corners, and gives the function to the color at a place. */
function drawn(view: DrawingView, corners: Corners, opacity = 1) {
  const context = canvasOf(view.width, view.height);
  const overlay = {
    node: 0,
    corners,
    bbox: [-180, -90, 180, 90],
    href: "a.png",
    color: "red",
    opacity,
    order: 0,
  } as const;
  drawCurved(context, view, overlay, quarters());
  const { data } = context.getImageData(0, 0, view.width, view.height);
  const toPixel = pixelsOf(view);
  return (place: Corner): readonly number[] | undefined => {
    const [x, y] = toPixel(...place).map(Math.floor);
    const isInside = x !== undefined && y !== undefined && x >= 0 && y >= 0;
    if (!isInside || x >= view.width || y >= view.height) {
      return undefined;
    }
    return Array.from(data.subarray(4 * (y * view.width + x), 4 * (y * view.width + x) + 4));
  };
}

/** A view of so many meters around a place of the map. */
function viewOf(
  definition: string,
  reach: number,
  [x, y]: readonly [number, number] = [0, 0],
): DrawingView {
  return {
    crs: "",
    projection: projectionFrom(new Proj4Projection(`${definition} +datum=WGS84`)),
    bbox: [x - reach, y - reach, x + reach, y + reach],
    width: SIZE,
    height: SIZE,
    pixelRatio: 1,
  };
}

describe("an image on a map where north is not up", () => {
  it.each([
    ["+proj=stere +lat_0=90 +lon_0=0", 8e6],
    ["+proj=stere +lat_0=90 +lon_0=170", 8e6],
    ["+proj=ortho +lat_0=40 +lon_0=0", 6.5e6],
    ["+proj=moll", 18.2e6],
    ["+proj=robin", 17.2e6],
    ["+proj=sinu", 20.1e6],
    ["+proj=laea +lat_0=45 +lon_0=-30", 12e6],
    ["+proj=aeqd +lat_0=90", 20.1e6],
    ["+proj=lcc +lat_1=30 +lat_2=60 +lat_0=45 +lon_0=10", 9e6],
    ["+proj=gnom +lat_0=60 +lon_0=10", 7e6],
    ["+proj=utm +zone=33", 9e6, [5e5, 6e6]],
    ["+proj=tmerc +lat_0=0 +lon_0=20", 9e6, [0, 5e6]],
    ["+proj=ob_tran +o_proj=moll +o_lat_p=45 +o_lon_p=0 +lon_0=60", 18.2e6],
  ] as const)(
    "is where it belongs with %s",
    (definition, reach, middle?: readonly [number, number]) => {
      const view = viewOf(definition, reach, middle);
      const at = drawn(view, boxOf(-10, 30, 50, 74));
      let count = 0;
      for (let i = 0; i < 10; i += 1) {
        for (let j = 0; j < 10; j += 1) {
          const [longitude, latitude] = [-5 + 5.5 * i, 72 - 4.4 * j];
          // Near the lines between the quarters it is a mixture.
          const color = at([longitude, latitude]);
          if (color !== undefined && Math.abs(latitude - 52) > 2 && Math.abs(longitude - 20) > 5) {
            count += 1;
            const expected = COLORS[(longitude > 20 ? 1 : 0) + (latitude < 52 ? 2 : 0)];
            expect(color, `${longitude} ${latitude}`).toEqual(expected);
          }
        }
      }
      expect(count).toBeGreaterThan(50);
      for (const place of [
        [-20, 50],
        [60, 50],
        [20, 20],
        [20, 80],
      ] as const) {
        expect(at(place) ?? NOTHING, `${place[0]} ${place[1]}`).toEqual(NOTHING);
      }
    },
  );

  it("is not beside the earth, nor twice on it", () => {
    const view = viewOf("+proj=aeqd +lat_0=90", 30e6);
    const context = canvasOf(SIZE, SIZE);
    const all = { node: 0, bbox: [-180, -90, 180, 90], href: "a", color: "red", order: 0 } as const;
    const corners = boxOf(-180, -90, 180, 90);
    drawCurved(context, view, { ...all, corners, opacity: 1 }, quarters());
    const opacityAt = (x: number, y: number) => context.getImageData(x, y, 1, 1).data[3];
    // The earth is a circle with 20,000 kilometers around the pole.
    expect(opacityAt(128, 128)).toBe(255);
    expect(opacityAt(128 + 80, 128)).toBe(255);
    expect([opacityAt(128 + 95, 128), opacityAt(5, 5)]).toEqual([0, 0]);
  });
});

describe("the outline of an image that cannot be had", () => {
  it("ends at the horizon, and goes on where the area comes back", () => {
    const view = viewOf("+proj=ortho +lat_0=0 +lon_0=0", 6.5e6);
    const context = canvasOf(SIZE, SIZE);
    drawOutline(context, view, {
      node: 0,
      corners: boxOf(20, -40, 160, 40),
      bbox: [20, -40, 160, 40],
      href: "a.png",
      color: "red",
      opacity: 1,
      order: 0,
    });
    const { data } = context.getImageData(0, 0, SIZE, SIZE);
    const isDrawn = (x: number, y: number): boolean => (data[4 * (SIZE * y + x) + 3] ?? 0) > 100;
    // The parallels of 40 degrees are 81 pixels from the middle, and the meridian of 20 degrees 43.
    expect([isDrawn(190, 47), isDrawn(190, 209), isDrawn(171, 128)]).toEqual([true, true, true]);
    const columns = Array.from({ length: SIZE - 180 }, (_, index) => 180 + index);
    expect(columns.filter((x) => isDrawn(x, 128))).toEqual([]);
  });
});
