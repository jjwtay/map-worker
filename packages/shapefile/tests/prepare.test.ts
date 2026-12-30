import type { MultiPatchShape, Shape } from "@shapefile-ts/parser";
import { SeenArea, visibleShape, walkWkb } from "@map-worker/toolkit/drawing";
import type { BoundingBox } from "@map-worker/core/plugin";
import { describe, expect, it } from "vitest";

import { prepare } from "../src/internal/prepare.ts";

type Position = readonly [number, number];

const square = (x: number, y: number, size: number): readonly Position[] => [
  [x, y],
  [x, y + size],
  [x + size, y + size],
  [x + size, y],
  [x, y],
];
/** 100 by 100 pixels. */
const viewOf = (bbox: BoundingBox) =>
  new SeenArea({ crs: "EPSG:4326", bbox, width: 100, height: 100, pixelRatio: 1 }, bbox, 0);

/** The lines and rings that are drawn of a shape. */
function drawn(shape: Shape, view: SeenArea): readonly (readonly Position[])[] {
  const lines: Position[][] = [];
  for (const prepared of prepare(7, shape)) {
    const wkb = visibleShape(prepared, view)?.wkb;
    if (wkb !== undefined) {
      walkWkb(wkb, {
        point: (x, y) => lines.push([[x, y]]),
        begin: (x, y) => lines.push([[x, y]]),
        lineTo: (x, y) => lines.at(-1)?.push([x, y]),
        close: () => {},
      });
    }
  }
  return lines;
}

describe("what is drawn of a shape", () => {
  it("is each point and each line", () => {
    const view = viewOf([0, 0, 10, 10]);
    expect(drawn({ type: "point", x: 1, y: 2 }, view)).toEqual([[[1, 2]]]);
    const positions = Float64Array.of(1, 1, 2, 2, 99, 99);
    const box = [1, 1, 99, 99] as const;
    expect(drawn({ type: "multipoint", box, positions }, view)).toEqual([[[1, 1]], [[2, 2]]]);
    const parts = Uint32Array.of(0);
    expect(drawn({ type: "polyline", box, positions, parts }, view)).toEqual([
      [
        [1, 1],
        [2, 2],
        [99, 99],
      ],
    ]);
  });

  it("is nothing for a point that is not at numbers", () => {
    expect(prepare(1, { type: "point", x: Number.NaN, y: 1 })).toEqual([]);
  });

  it("has the box of its positions, whatever the file says, and nothing else of the record", () => {
    const shape: Shape = {
      type: "polyline",
      box: [50, 50, 60, 60],
      positions: Float64Array.of(1, 1, 2, 2),
      parts: Uint32Array.of(0),
      z: Float64Array.of(7, 8),
    };
    const [prepared = {}] = prepare(1, shape);
    expect(prepared).toMatchObject({ box: [1, 1, 2, 2] });
    expect(Object.keys(prepared).toSorted()).toEqual([
      "box",
      "kind",
      "number",
      "parts",
      "pieces",
      "positions",
    ]);
    expect(drawn(shape, viewOf([0, 0, 10, 10]))).toHaveLength(1);
  });

  it("is each surface of a multipatch on its own, so that they do not cut holes", () => {
    const strip = [0, 0, 1, 0, 0, 1, 1, 1];
    const patch: MultiPatchShape = {
      type: "multipatch",
      box: [0, 0, 5, 5],
      positions: Float64Array.from([
        ...strip,
        ...strip,
        ...square(0, 0, 5).flat(),
        ...square(1, 1, 1).flat(),
        ...square(0, 0, 5).flat(),
      ]),
      parts: Uint32Array.of(0, 4, 8, 13, 18),
      kinds: ["triangleStrip", "triangleFan", "outerRing", "innerRing", "ring"],
      z: new Float64Array(23),
    };
    const shapes = prepare(3, patch);
    expect(shapes.map(({ number, parts }) => [number, parts.length])).toEqual([
      [3, 2],
      [3, 2],
      [3, 2],
      [3, 1],
    ]);
    expect(drawn(patch, viewOf([0, 0, 10, 10]))[1]).toEqual([
      [1, 0],
      [0, 1],
      [1, 1],
      [1, 0],
    ]);
  });
});
