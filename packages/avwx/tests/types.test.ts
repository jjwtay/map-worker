import type { AvwxLayer } from "@map-worker/avwx";
import { describe, expectTypeOf, it } from "vitest";

describe("AvwxLayer", () => {
  it("has the options of its product, and no others", () => {
    expectTypeOf<{ product: "pirep"; plainReports: true }>().toExtend<AvwxLayer>();
    expectTypeOf<{ product: "metar"; units: "metric" }>().toExtend<AvwxLayer>();
    expectTypeOf<Extract<AvwxLayer, { product: "metar" }>>().not.toHaveProperty("plainReports");
    expectTypeOf<{ product: "metar"; units: "miles" }>().not.toExtend<AvwxLayer>();
  });
});
