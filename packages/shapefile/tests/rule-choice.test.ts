import type { FeatureFilter } from "@map-worker/core/plugin";
import { openShapefile, type ReadRange, writeShapefile } from "@shapefile-ts/parser";
import { describe, expect, it } from "vitest";

import { fieldsOf } from "../src/internal/record-fields.ts";
import { RuleChoice } from "../src/internal/rule-choice.ts";

const { signal } = new AbortController();
const COUNT = 2000;
const KINDS = ["road", "rail", null, "ferry"] as const;
const all = Array.from({ length: COUNT }, (_, i) => ({
  number: i + 1,
  KIND: KINDS[(i * 7) % 4] ?? null,
  LANES: (i * 31) % 9,
  TEXT: "x".repeat(200),
  isDeleted: i % 17 === 3,
}));
const { files } = writeShapefile({
  records: all.map(({ KIND, LANES, TEXT }) => ({ shape: null, attributes: { KIND, LANES, TEXT } })),
});
const dbf = files.dbf.slice();
const view = new DataView(dbf.buffer);
for (const { number, isDeleted } of all) {
  if (isDeleted) {
    dbf[view.getUint16(8, true) + (number - 1) * view.getUint16(10, true)] = 0x2a;
  }
}

/** More of them than there are bits in a byte. */
const lanes = Array.from({ length: 9 }, (_, value): FeatureFilter => ({
  op: "=",
  field: "LANES",
  value,
}));
const road: FeatureFilter = { op: "=", field: "KIND", value: "road" };
const filters = [road, ...lanes];

async function start(rules = filters, more = 0) {
  const asked = { bytes: 0, fails: false };
  const read: ReadRange = async (offset, length, given) => {
    await new Promise((resolve) => setTimeout(resolve, 2));
    given?.throwIfAborted();
    if (asked.fails) {
      throw new Error("offline");
    }
    const part = dbf.slice(offset, offset + length);
    asked.bytes += part.length;
    return part;
  };
  const table = await openShapefile({ dbf: read });
  asked.bytes = 0;
  const choice = new RuleChoice(
    rules.map((filter) => ({ filter })),
    table,
    fieldsOf(table.fields),
    COUNT + more,
  );
  return { asked, choice };
}
const numbers = all.map(({ number }) => number);

describe("the rule of a record", () => {
  it("is the first that fits, of those at the scale", async () => {
    const { choice } = await start();
    for (const active of [
      [road, ...lanes],
      [lanes[8], road],
      [lanes[1], undefined],
    ]) {
      const ruleOf = await choice.of(numbers, active, signal);
      const expected = all.map(({ KIND, LANES, isDeleted }) => {
        const rule = active.findIndex(
          (filter) =>
            filter === undefined || (filter === road ? KIND === "road" : filter === lanes[LANES]),
        );
        return isDeleted || rule === -1 ? undefined : rule;
      });
      expect(numbers.map(ruleOf)).toEqual(expected);
    }
  });

  it("needs nothing of the table when the first rule is for all", async () => {
    const { asked, choice } = await start();
    expect((await choice.of(numbers, undefined, signal))(1)).toBe(0);
    expect((await choice.of(numbers, [undefined, road], signal))(1)).toBe(0);
    expect(asked.bytes).toBe(0);
  });

  it("is read once, also for images at the same time and other scales", async () => {
    const { asked, choice } = await start();
    await Promise.all(
      [0, 100, 200, 300].map(async (from) =>
        choice.of(numbers.slice(from, from + 700), filters, signal),
      ),
    );
    expect(asked.bytes).toBeLessThan((dbf.length * 1000 * 1.2) / COUNT);
    asked.bytes = 0;
    await choice.of(numbers.slice(0, 1000), [lanes[3]], signal);
    expect(asked.bytes).toBe(0);
    // Only the new ones are read when the map is moved.
    await choice.of(numbers.slice(500, 1100), filters, signal);
    expect(asked.bytes).toBeLessThan((dbf.length * 100 * 1.5) / COUNT);
  });

  it("is that of nothing for a shape without a row", async () => {
    const isNull = { op: "isNull", field: "KIND" } as const;
    const { choice } = await start([road, isNull], 5);
    expect((await choice.of([COUNT + 5], [road], signal))(COUNT + 5)).toBeUndefined();
    expect((await choice.of([COUNT + 5], [road, isNull], signal))(COUNT + 5)).toBe(1);
  });

  it("is still there for others when one image is not needed any more", async () => {
    const { choice } = await start();
    const own = new AbortController();
    const gone = choice.of(numbers, filters, own.signal);
    const kept = choice.of(numbers, filters, signal);
    setTimeout(() => own.abort(new Error("moved")), 1);
    await expect(gone).rejects.toThrow("moved");
    expect((await kept)(1)).toBe(0);
  });

  it("is asked for again after a failure", async () => {
    const { asked, choice } = await start();
    asked.fails = true;
    await expect(choice.of(numbers, filters, signal)).rejects.toThrow("offline");
    asked.fails = false;
    expect((await choice.of(numbers, filters, signal))(1)).toBe(0);
  });

  it("refuses a filter that it does not have, such as one of styles that were replaced", async () => {
    const { choice } = await start();
    await expect(choice.of([1], [{ ...road }], signal)).rejects.toThrow("The styles have changed");
  });
});
