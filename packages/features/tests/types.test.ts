import { describe, expectTypeOf, it } from "vitest";

import type { FeatureData } from "@map-worker/features";

describe("FeatureData", () => {
  it("takes GeoJSON that is written in the code", () => {
    const data: FeatureData = {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          id: 1,
          geometry: { type: "Point", coordinates: [5, 52] },
          properties: { name: "Utrecht" },
        },
        { geometry: null, properties: null },
      ],
    };
    expectTypeOf(data).toExtend<FeatureData>();
  });

  it("takes a file that was imported, whose types are only text", () => {
    interface Imported {
      type: "FeatureCollection";
      features: {
        type: string;
        geometry: { type: string; coordinates: number[][][] };
        properties: { name: string };
      }[];
    }
    expectTypeOf<Imported>().toExtend<FeatureData>();
  });
});
