import { PROPERTY_FILTERS, propertyTest } from "@map-worker/features/store";
import { describe, expect, it } from "vitest";

const fields = [
  { name: "people", type: "integer" },
  { name: "name", type: "string" },
] as const;

describe("a test of properties", () => {
  it("says whether they meet a filter", () => {
    const test = propertyTest(
      {
        op: "and",
        filters: [
          { op: ">", field: "people", value: 5 },
          { op: "not", filter: { op: "like", field: "name", pattern: "A%" } },
        ],
      },
      fields,
    );
    expect(test({ people: 6, name: "Bern" })).toBe(true);
    expect(test({ people: 6, name: "Aarau" })).toBe(false);
    // What is null is not known, also with "not".
    expect(test({ people: 6, name: null })).toBe(false);
    expect(test({})).toBe(false);
  });

  it("is not possible for a geometry, or for a value of another type", () => {
    const geometry = { type: "Point", coordinates: [0, 0] } as const;
    expect(PROPERTY_FILTERS).not.toContain("intersects");
    expect(() => propertyTest({ op: "intersects", geometry }, fields)).toThrow(/geometry/);
    expect(() => propertyTest({ op: "=", field: "people", value: "x" }, fields)).toThrow(/people/);
  });
});
