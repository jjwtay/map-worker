import {
  DRAWABLE_CRSS,
  fromDegrees,
  lookOf,
  projectionOf,
  reachOf,
  resolutionOf,
  toDegrees,
  walkWkb,
} from "@map-worker/toolkit/drawing";
import { MemoryStore } from "@map-worker/toolkit/store";
import { describe, expect, it } from "vitest";

describe("looks", () => {
  it("have all that a style leaves out", () => {
    expect(lookOf({ stroke: "red" })).toEqual({
      fill: "#3388ff66",
      stroke: "red",
      strokeWidth: 1.5,
      pointRadius: 5,
    });
  });

  it("reach as far as their point and half of their line", () => {
    expect(reachOf(lookOf({ strokeWidth: 4, pointRadius: 5 }))).toBe(8);
    expect(reachOf(lookOf({ stroke: "none", strokeWidth: 4, pointRadius: 5 }))).toBe(6);
  });
});

describe("projections", () => {
  it.each(DRAWABLE_CRSS)("go to %s and back, with a margin", (crs) => {
    const projection = projectionOf({ crs });
    const there = fromDegrees(projection, [4, 50, 6, 52], 0.5);
    const back = toDegrees(projection, there, -0.5);
    for (const [index, degrees] of [4, 50, 6, 52].entries()) {
      expect(back[index]).toBeCloseTo(degrees, 9);
    }
  });

  it("are only there for the CRSs in the list", () => {
    expect(() => projectionOf({ crs: "EPSG:28992" })).toThrow('"EPSG:28992" is not possible');
  });

  it("have the size of a pixel of the page", () => {
    const view = { crs: "EPSG:4326", bbox: [0, 0, 10, 10], width: 100, height: 100 } as const;
    expect(resolutionOf({ ...view, pixelRatio: 2 })).toBe(0.2);
  });
});

describe("walkWkb", () => {
  it("goes through the points, lines and rings of a shape of a store", async () => {
    const { signal } = new AbortController();
    const walked = async (
      type: "MultiPoint" | "MultiLineString" | "Polygon",
      coordinates: never,
    ) => {
      const geometry = { type, coordinates };
      const store = new MemoryStore([
        { name: "a", fields: [], features: [{ id: "1", geometry, properties: {} }] },
      ]);
      const [[shape] = []] = await store.shapes("a", [[0, 0, 9, 9]], signal);
      const steps: string[] = [];
      walkWkb(shape?.wkb ?? new Uint8Array(), {
        point: (x, y) => steps.push(`point ${x} ${y}`),
        begin: (x, y) => steps.push(`begin ${x} ${y}`),
        lineTo: (x, y) => steps.push(`to ${x} ${y}`),
        close: () => steps.push("close"),
      });
      return steps.join(", ");
    };
    const line = [
      [0, 0],
      [1, 2],
    ];
    expect(await walked("MultiPoint", line as never)).toBe("point 0 0, point 1 2");
    expect(await walked("MultiLineString", [line, line] as never)).toBe(
      "begin 0 0, to 1 2, begin 0 0, to 1 2",
    );
    expect(await walked("Polygon", [line] as never)).toBe("begin 0 0, to 1 2, close");
  });
});
