import type { FeatureFilter } from "@map-worker/core/protocol";
import { describe, expect, it } from "vitest";

import { areDisjoint } from "../src/internal/disjoint.ts";

const field = "a";
const like = (pattern: string): FeatureFilter => ({ op: "like", field, pattern });
const is = (op: "=" | "<>" | "<" | "<=" | ">" | ">=", value: string): FeatureFilter => ({
  op,
  field,
  value,
});

describe("areDisjoint", () => {
  it.each<[boolean, FeatureFilter, FeatureFilter]>([
    [true, like("1.%"), like("2.%")],
    [false, like("1%"), like("1.%")],
    [false, like("%1"), like("2%")],
    [false, like("_1"), like("21")],
    [true, is("=", "Bern"), like("A%")],
    [false, is("=", "Bern"), like("B%")],
    // As numbers they are the same, so the text says nothing.
    [false, is("=", "7"), like("07%")],
    [true, is("=", "a"), is("=", "b")],
    [false, is("=", "7"), is("=", "7.0")],
    [true, is("=", "7"), is("<>", "7")],
    [true, is("<", "5"), is(">=", "5")],
    [false, is("<=", "5"), is(">=", "5")],
    [true, is("<", "5"), is(">", "5")],
    [false, is("<", "5"), is("<", "4")],
    [false, is("<", "b"), is(">", "c")],
    [true, { op: "isNull", field }, is("=", "7")],
    [false, { op: "isNull", field }, { op: "isNull", field }],
    [false, is("=", "1"), { op: "=", field: "b", value: "2" }],
    [true, { op: "or", filters: [is("=", "1"), is("=", "2")] }, is("=", "3")],
    [false, { op: "or", filters: [is("=", "1"), is("=", "3")] }, is("=", "3")],
    [true, { op: "and", filters: [is(">", "1"), is("<", "2")] }, is("=", "3")],
    [false, { op: "not", filter: is("=", "1") }, is("=", "1")],
  ])("is %s for %j and %j, in both orders", (expected, a, b) => {
    expect([areDisjoint(a, b), areDisjoint(b, a)]).toEqual([expected, expected]);
  });
});
