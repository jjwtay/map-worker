import { describe, expect, it } from "vitest";

import { acrossSeam } from "../src/internal/seam.ts";
import type { Rings } from "../src/internal/surfaces.ts";

const rings = (...parts: readonly (readonly number[])[]) => ({
  positions: Float64Array.from(parts.flat()),
  parts: Uint32Array.from(parts, (_, i) => parts.slice(0, i).flat().length / 2),
});
/** Whether a place is inside, by the rule of the drawing. */
function isInside({ positions, parts }: Rings, x: number, y: number): boolean {
  let inside = false;
  for (const [index, from] of parts.entries()) {
    const to = parts[index + 1] ?? positions.length / 2;
    for (let i = from; i < to; i += 1) {
      const j = i + 1 < to ? i + 1 : from;
      const [ax = 0, ay = 0, bx = 0, by = 0] = [
        positions[2 * i],
        positions[2 * i + 1],
        positions[2 * j],
        positions[2 * j + 1],
      ];
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }
    }
  }
  return inside;
}

describe("shapes at 180 degrees", () => {
  it("are the same when they do not cross it", () => {
    const shape = rings([0, 0, 0, 10, 10, 10, 0, 0], [170, 0, 180, 5, 170, 5, 170, 0]);
    expect(acrossSeam(shape, true)).toBe(shape);
  });

  it("are on both sides when they cross it, with their holes", () => {
    const shape = acrossSeam(
      rings(
        [170, 0, 170, 10, -170, 10, -170, 0, 170, 0],
        [-178, 4, -176, 4, -176, 6, -178, 6, -178, 4],
        [172, 4, 174, 4, 174, 6, 172, 6, 172, 4],
      ),
      true,
    );
    expect(isInside(shape, 171, 5)).toBe(true);
    expect(isInside(shape, 173, 5)).toBe(false);
    expect(isInside(shape, 179, 5)).toBe(true);
    expect(isInside(shape, -179, 5)).toBe(true);
    expect(isInside(shape, -177, 5)).toBe(false);
    expect(isInside(shape, -171, 5)).toBe(true);
    expect(isInside(shape, 0, 5)).toBe(false);
  });

  it("are lines on both sides", () => {
    const { positions, parts } = acrossSeam(rings([175, 0, -175, 10], [0, 0, 1, 1]), false);
    expect([...positions]).toEqual([175, 0, 185, 10, -185, 0, -175, 10, 0, 0, 1, 1]);
    expect([...parts]).toEqual([0, 2, 4]);
  });

  it("have the pole inside when they go around it", () => {
    const coast = Array.from({ length: 37 }, (_, i) => [
      ((((5 + 10 * i + 180) % 360) + 360) % 360) - 180,
      -70 + (i % 2),
    ]);
    const lake = Array.from({ length: 37 }, (_, i) => [
      ((((5 - 10 * i + 180) % 360) + 360) % 360) - 180,
      -85,
    ]);
    for (const outer of [coast, coast.toReversed()]) {
      const shape = acrossSeam(rings(outer.flat()), true);
      for (const x of [-179, -100, 0, 7, 179]) {
        expect(isInside(shape, x, -80)).toBe(true);
        expect(isInside(shape, x, -89)).toBe(true);
        expect(isInside(shape, x, -60)).toBe(false);
      }
      // The seam is at the edge of the map, where no outline can be seen.
      const straight = [...shape.positions].filter((_, at) => at % 2 === 0);
      expect(Math.min(...straight)).toBe(-180);
      expect(Math.max(...straight)).toBe(180);
    }
    const around = acrossSeam(rings(coast.flat(), lake.flat()), true);
    expect(isInside(around, 50, -80)).toBe(true);
    expect(isInside(around, 50, -88)).toBe(false);
  });

  it("have the pole inside when the coast crosses 180 degrees more than once", () => {
    const coast = [
      [-170, -70],
      [-90, -70],
      [0, -70],
      [90, -70],
      [175, -70],
      [-178, -71],
      [-178, -74],
      [178, -75],
      [178, -78],
      [-170, -78],
      [-170, -70],
    ];
    const shape = acrossSeam(rings(coast.flat()), true);
    expect(isInside(shape, 170, -72.5)).toBe(true);
    expect(isInside(shape, -175, -72.5)).toBe(false);
    for (const x of [-179.5, -100, 100, 179.5]) {
      expect(isInside(shape, x, -85)).toBe(true);
      expect(isInside(shape, x, -60)).toBe(false);
    }
  });
});
