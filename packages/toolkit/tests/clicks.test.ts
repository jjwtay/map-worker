import type { MapFeature } from "@map-worker/core/plugin";
import type { FoundFeatures } from "@map-worker/toolkit";
import { overlaps, pixelBox, union } from "@map-worker/toolkit/drawing";
import { foundFeatures, MemoryStore } from "@map-worker/toolkit/store";
import { describe, expect, expectTypeOf, it } from "vitest";

const { signal } = new AbortController();

const town = (id: string): MapFeature => ({
  id,
  geometry: { type: "Point", coordinates: [Number(id), 0] },
  properties: { name: `Town ${id}` },
});
const store = new MemoryStore([
  {
    name: "towns",
    fields: [{ name: "name", type: "string" }],
    features: ["1", "2", "3"].map(town),
  },
]);

describe("pixelBox", () => {
  it("is the box of a pixel, whose rows are counted from the north", () => {
    const image = { bbox: [0, 100, 40, 120], width: 4, height: 2 } as const;
    expect(pixelBox({ ...image, i: 0, j: 0 })).toEqual([0, 110, 10, 120]);
    expect(pixelBox({ ...image, i: 3, j: 1 })).toEqual([30, 100, 40, 110]);
  });
});

describe("foundFeatures", () => {
  it("gives the features of a click in the order of their ids", async () => {
    const found = await foundFeatures(store, { layer: "towns", ids: ["3", "1"] }, signal);
    expectTypeOf(found).toEqualTypeOf<FoundFeatures | undefined>();
    expect(found).toEqual({
      type: "FeatureCollection",
      features: [
        { type: "Feature", ...town("3") },
        { type: "Feature", ...town("1") },
      ],
    });
  });

  it("can leave out the geometries", async () => {
    const wanted = { layer: "towns", ids: ["2"], geometry: false };
    const found = await foundFeatures(store, wanted, signal);
    expect(found?.features).toEqual([{ type: "Feature", ...town("2"), geometry: null }]);
  });

  it("is nothing without an id", async () => {
    expect(await foundFeatures(store, { layer: "towns", ids: [] }, signal)).toBeUndefined();
  });
});

describe("the boxes", () => {
  it("can be put together, also when one is missing", () => {
    expect(union([0, 0, 1, 1], [-1, 5, 0, 6])).toEqual([-1, 0, 1, 6]);
    expect(union(undefined, [0, 0, 1, 1])).toEqual([0, 0, 1, 1]);
    expect(union(undefined, undefined)).toBeUndefined();
    expectTypeOf(union([0, 0, 1, 1], undefined)).not.toBeNullable();
  });

  it("overlap when they touch", () => {
    expect(overlaps([0, 0, 1, 1], [1, 1, 2, 2])).toBe(true);
    expect(overlaps([0, 0, 1, 1], [1.1, 0, 2, 2])).toBe(false);
  });
});
