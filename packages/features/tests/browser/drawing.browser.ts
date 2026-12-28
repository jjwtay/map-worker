import {
  CLICK_TOLERANCE,
  type DrawingView,
  drawShapes,
  lookOf,
  shapesAt,
} from "@map-worker/features/drawing";
import { MemoryStore, type Shape } from "@map-worker/features/store";
import { describe, expect, it } from "vitest";

const { signal } = new AbortController();
const LOOKS = [lookOf({ fill: "#f00", stroke: "none" }), lookOf({ fill: "#00f", stroke: "none" })];
/** 4 by 4 degrees, with 10 pixels for each. */
const VIEW: DrawingView = {
  crs: "EPSG:4326",
  bbox: [0, 0, 4, 4],
  width: 40,
  height: 40,
  pixelRatio: 1,
};

const square = (id: string, from: number, to: number) => ({
  id,
  geometry: {
    type: "Polygon" as const,
    coordinates: [
      [
        [from, from],
        [to, from],
        [to, to],
        [from, to],
        [from, from],
      ],
    ],
  },
  properties: {},
});

/** Two squares, the second over the first, with the look of their place. */
async function squares(): Promise<readonly Shape[]> {
  const features = [square("a", 0, 2), square("b", 1, 3)];
  const store = new MemoryStore([{ name: "all", fields: [], features }]);
  const [shapes = []] = await store.shapes("all", [VIEW.bbox], signal);
  return shapes.map((shape, rule) => ({ ...shape, rule }));
}

describe("shapes of a plugin's own", () => {
  it("are drawn with the look of their rule, the last on top", async () => {
    const canvas = await drawShapes(await squares(), LOOKS, VIEW, signal);
    const context = canvas.getContext("2d");
    const at = (x: number, y: number) => [...(context?.getImageData(x, y, 1, 1).data ?? [])];
    expect([canvas.width, canvas.height]).toEqual([40, 40]);
    expect(at(5, 35)).toEqual([255, 0, 0, 255]);
    expect(at(15, 25)).toEqual([0, 0, 255, 255]);
    expect(at(35, 5)).toEqual([0, 0, 0, 0]);
  });

  it("are not drawn without a look", async () => {
    const canvas = await drawShapes(await squares(), LOOKS.slice(0, 1), VIEW, signal);
    const data = canvas.getContext("2d")?.getImageData(25, 15, 1, 1).data ?? [];
    expect([...data]).toEqual([0, 0, 0, 0]);
  });

  it("are found at a pixel, the topmost first, and a little beside them", async () => {
    const shapes = await squares();
    const at = (i: number, j: number, count = 9) => shapesAt(shapes, LOOKS, VIEW, { i, j, count });
    expect(at(15, 25)).toEqual(["b", "a"]);
    expect(at(15, 25, 1)).toEqual(["b"]);
    expect(at(29 + CLICK_TOLERANCE, 15)).toEqual(["b"]);
    expect(at(31 + CLICK_TOLERANCE, 15)).toEqual([]);
  });
});
