import { Proj4Projection } from "@mapez/mapi-proj4";
import {
  contextOf,
  type DrawingView,
  labelPlace,
  projectionFrom,
} from "@map-worker/toolkit/drawing";
import { describe, expect, it } from "vitest";

import { drawEdges } from "../../src/internal/edges.ts";
import { markShapes } from "../../src/internal/marks.ts";
import type { ShapeReport } from "../../src/internal/reports.ts";

const EARTH = 6_500_000;
/** Half of the earth from space, with 0 and 0 at the pixel 100. Its edge is 98 pixels away. */
const GLOBE: DrawingView = {
  crs: "",
  projection: projectionFrom(new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0 +datum=WGS84")),
  bbox: [-EARTH, -EARTH, EARTH, EARTH],
  width: 200,
  height: 200,
  pixelRatio: 1,
};
/** From 20 degrees east to far behind the horizon. */
const RING = [
  [20, -40],
  [160, -40],
  [160, 40],
  [20, 40],
  [20, -40],
] as const;

const reportOf = (coordinates: ShapeReport["geometry"] & { type: "Polygon" }): ShapeReport => ({
  id: "a",
  type: "Airspace",
  draws: "shape",
  isMarked: true,
  geometry: coordinates,
  properties: {},
  style: { color: "#ff0000", width: 1, dashes: [], fillOpacity: 0, text: "" },
  label: labelPlace(coordinates),
  chart: {
    color: "#ff0000",
    width: 1,
    dashes: [],
    fillOpacity: 0,
    edge: "band",
    edgeWidth: 8,
    edgeOpacity: 1,
    text: "",
    label: "",
  },
});

function drawn(paint: (context: OffscreenCanvasRenderingContext2D) => void) {
  const context = contextOf(200, 200);
  paint(context);
  const { data } = context.getImageData(0, 0, 200, 200);
  return (x: number, y: number): boolean => (data[4 * (200 * y + x) + 3] ?? 0) > 100;
}

describe("the edge of an airspace that goes behind the horizon", () => {
  it.each([
    ["one way", RING],
    ["the other way", RING.toReversed()],
    ["from behind", [...RING.slice(1), RING[1]]],
  ])("is on its inside, and not along the horizon, with positions that go %s", (_, ring) => {
    const report = reportOf({ type: "Polygon", coordinates: [ring] });
    const isDrawn = drawn((context) => drawEdges(context, [report], GLOBE));
    // Below the parallel of 40 degrees north, which is at 37.
    expect([isDrawn(150, 41), isDrawn(150, 33), isDrawn(150, 50)]).toEqual([true, false, false]);
    expect([isDrawn(150, 159), isDrawn(150, 167)]).toEqual([true, false]);
    // To the right of the meridian of 20 degrees, which is at 133.
    expect([isDrawn(137, 100), isDrawn(129, 100)]).toEqual([true, false]);
    // The horizon is at 198 there, and no straight line leads from one end to the other.
    expect([isDrawn(194, 100), isDrawn(175, 100), isDrawn(170, 100)]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("is around a hole that goes there too", () => {
    const hole = RING.map(([x, y]) => [x + 20, y / 2]);
    const report = reportOf({ type: "Polygon", coordinates: [RING, hole] });
    const isDrawn = drawn((context) => drawEdges(context, [report], GLOBE));
    // The hole begins at 20 degrees north, which is at 66, and at 40 degrees east, at 163.
    expect([isDrawn(175, 62), isDrawn(175, 70)]).toEqual([true, false]);
    expect([isDrawn(159, 100), isDrawn(167, 100)]).toEqual([true, false]);
  });

  it("has a mark that ends there as well", () => {
    const report = reportOf({ type: "Polygon", coordinates: [RING] });
    const isDrawn = drawn((context) => markShapes(context, [report], GLOBE));
    expect([isDrawn(150, 37), isDrawn(133, 100), isDrawn(150, 163)]).toEqual([true, true, true]);
    expect([isDrawn(197, 100), isDrawn(175, 100)]).toEqual([false, false]);
  });
});
