import type { BoundingBox } from "@map-worker/core/plugin";
import { describe, expect, it } from "vitest";

import {
  type PreparedShape,
  prepareShape,
  SeenArea,
  SeenDots,
  type ShapePositions,
  visibleShape,
  walkWkb,
} from "../src/drawing.ts";

type Position = readonly [number, number];

interface Shape {
  readonly kind: PreparedShape["kind"];
  readonly shape: ShapePositions;
}

const shapeOf = (kind: Shape["kind"], ...parts: readonly (readonly Position[])[]): Shape => ({
  kind,
  shape: {
    positions: Float64Array.from(parts.flat(2)),
    parts: Uint32Array.from(parts, (_, i) => parts.slice(0, i).flat().length),
  },
});
const polygon = (...rings: readonly (readonly Position[])[]): Shape => shapeOf("area", ...rings);
const square = (x: number, y: number, size: number): readonly Position[] => [
  [x, y],
  [x, y + size],
  [x + size, y + size],
  [x + size, y],
  [x, y],
];
const circle = (count: number, radius = 1): readonly Position[] =>
  Array.from({ length: count + 1 }, (_, i): Position => {
    const angle = (2 * Math.PI * (i % count)) / count;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });

/** 100 by 100 pixels. */
const viewOf = (bbox: BoundingBox, crs = "EPSG:4326", margin = 0) =>
  new SeenArea({ crs, bbox, width: 100, height: 100, pixelRatio: 1 }, bbox, margin);

/** The lines and rings that are drawn of a shape. */
function drawn(
  { kind, shape }: Shape,
  view: SeenArea,
  dots?: SeenDots,
): readonly (readonly Position[])[] {
  const lines: Position[][] = [];
  const prepared = prepareShape(kind, shape);
  const { wkb } = (prepared && visibleShape(prepared, view, dots && { dots, rule: 0 })) ?? {};
  if (wkb !== undefined) {
    walkWkb(wkb, {
      point: (x, y) => lines.push([[x, y]]),
      begin: (x, y) => lines.push([[x, y]]),
      lineTo: (x, y) => lines.at(-1)?.push([x, y]),
      close: () => {},
    });
  }
  return lines;
}

describe("what is drawn of a shape", () => {
  it("is all of it when all can be seen", () => {
    const shape = polygon(square(1, 1, 8), square(3, 3, 2));
    expect(drawn(shape, viewOf([0, 0, 10, 10]))).toEqual([square(1, 1, 8), square(3, 3, 2)]);
  });

  it("is nothing outside of the image, but for the margin in pixels", () => {
    const shape = polygon(square(11, 0, 5));
    expect(drawn(shape, viewOf([0, 0, 10, 10]))).toEqual([]);
    expect(drawn(shape, viewOf([0, 0, 10, 10], "EPSG:4326", 9))).toEqual([]);
    expect(drawn(shape, viewOf([0, 0, 10, 10], "EPSG:4326", 11))).toHaveLength(1);
  });

  it("leaves out positions that are less than half a pixel apart", () => {
    const [ring = []] = drawn(polygon(circle(100_000)), viewOf([-2, -2, 2, 2]));
    expect(ring.length).toBeLessThan(400);
    // It is still that circle, and still closed.
    expect(ring[0]).toEqual([1, 0]);
    expect(ring.at(-1)).toEqual([1, 0]);
    for (const [x, y] of ring) {
      expect(Math.hypot(x, y)).toBeCloseTo(1, 9);
    }
    for (const [i, [x, y]] of ring.entries()) {
      const [nextX, nextY] = ring[i + 1] ?? [x, y];
      expect(Math.hypot(nextX - x, nextY - y)).toBeLessThan(0.08);
    }
  });

  it("skips the parts of a large shape that are outside, and stays around the image", () => {
    const shape = polygon(circle(100_000));
    const near = viewOf([0.9999, -0.0001, 1.0001, 0.0001]);
    const [ring = []] = drawn(shape, near);
    expect(ring.length).toBeLessThan(1000);
    // Those in the image are as they were.
    const inside = circle(100_000).filter(([x, y]) => x > 0.9999 && Math.abs(y) < 0.0001);
    for (const position of inside.filter((_, i) => i % 5 === 0)) {
      const least = Math.min(...ring.map(([x, y]) => Math.hypot(x - position[0], y - position[1])));
      expect(least).toBeLessThan(0.000_002);
    }
    // The image is in the middle of the circle, which has to fill it.
    const middle = viewOf([-0.001, -0.001, 0.001, 0.001]);
    const [far = []] = drawn(shape, middle);
    expect(far.length).toBeGreaterThan(100);
  });

  it("is a dot for what is smaller than half a pixel, and one dot for each pixel", () => {
    const view = viewOf([0, 0, 100, 100]);
    const dots = new SeenDots();
    const tiny = polygon(square(50.2, 50.2, 0.1), square(50.35, 50.2, 0.1));
    expect(drawn(tiny, view, dots)).toHaveLength(1);
    expect(drawn(polygon(square(50.6, 50.6, 0.1)), view, dots)).toEqual([]);
    expect(drawn(polygon(square(51.6, 50.6, 0.1)), view, dots)).toHaveLength(1);
    // A click has to find each of them.
    expect(drawn(polygon(square(50.6, 50.6, 0.1)), view)).toHaveLength(1);
  });

  it("knows that a pixel of web mercator is smaller near the poles", () => {
    const mercator = viewOf([0, 11_000_000, 1_000_000, 12_000_000], "EPSG:3857");
    // A pixel is 0.09 degrees wide here, and only 0.03 high.
    const line = polygon([
      [1, 70.5],
      [1, 70.52],
      [1, 70.54],
      [1, 70.56],
      [1, 70.5],
    ]);
    expect(drawn(line, mercator)[0]?.length).toBeGreaterThan(2);
  });

  it("is each point and each line", () => {
    const view = viewOf([0, 0, 10, 10]);
    const positions: readonly Position[] = [
      [1, 1],
      [2, 2],
      [99, 99],
    ];
    expect(drawn(shapeOf("point", positions), view)).toEqual([[[1, 1]], [[2, 2]]]);
    expect(drawn(shapeOf("line", positions), view)).toEqual([positions]);
  });

  it("are drawn as one dot for each change of the rule on a pixel", () => {
    const dots = new SeenDots();
    expect([0, 0, 1, 1, 0].map((rule) => dots.take(5, 5, rule))).toEqual([
      true,
      false,
      true,
      false,
      // It is above the one of the other rule.
      true,
    ]);
    expect(dots.take(5, 6, 0)).toBe(true);
  });
});
