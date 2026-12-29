import type { BoundingBox, FeatureQuery } from "@map-worker/core/plugin";
import {
  type OpenShapefile,
  openShapefile,
  type ReadRange,
  type RecordInput,
  writeShapefile,
} from "@shapefile-ts/parser";
import { describe, expect, it } from "vitest";

import { Budget } from "../src/internal/budget.ts";
import { overlaps } from "../src/internal/boxes.ts";
import { Conversion } from "../src/internal/conversion.ts";
import { PartShapes } from "../src/internal/part-shapes.ts";
import { prepare } from "../src/internal/prepare.ts";
import { Records } from "../src/internal/records.ts";
import { wholeShapes } from "../src/internal/shape-source.ts";
import { sinusoidal } from "./projections.ts";

const { signal } = new AbortController();
const COUNT = 700;
const layer = "test";
/** As if by chance, but always the same. */
const mixed = (i: number): number => (i * 7919) % 1009;

/** Squares all over the world, with names that are there several times and some without one. */
const all = Array.from({ length: COUNT }, (_, i) => {
  const [x, y] = [(mixed(i) % 340) - 170, (mixed(i + 1) % 160) - 80];
  const NAME = i % 11 === 0 ? null : `Name ${mixed(i) % 50}`;
  const attributes = {
    NAME,
    SIZE: mixed(i + 2),
    BUILT: "2026-12-28",
    RATIO: i + 0.5,
    OPEN: i % 2 === 0,
    TEXT: "x".repeat(200),
  };
  return { number: i + 1, box: [x, y, x + 1, y + 1] as const, attributes, isDeleted: i % 13 === 5 };
});
const ringOf = ([west, south, east, north]: BoundingBox): readonly (readonly number[])[] => [
  [west, south],
  [west, north],
  [east, north],
  [east, south],
  [west, south],
];

function write(convert: (position: number[]) => readonly number[] = (position) => position) {
  const records = all.map(({ box, attributes }): RecordInput => ({
    attributes,
    shape: {
      type: "polygon",
      positions: Float64Array.from(ringOf(box).flatMap((position) => convert([...position]))),
      parts: Uint32Array.of(0),
    },
  }));
  const { files } = writeShapefile({ records }, { qix: true });
  const { shp = files.dbf, shx = files.dbf, qix = files.dbf } = files;
  const dbf = files.dbf.slice();
  const view = new DataView(dbf.buffer);
  for (const { number, isDeleted } of all) {
    if (isDeleted) {
      dbf[view.getUint16(8, true) + (number - 1) * view.getUint16(10, true)] = 0x2a;
    }
  }
  return { shp, shx, qix, dbf };
}
const plain = write();

/** Opens it in parts, and counts what is read. */
async function inParts(files = plain, conversion?: Conversion) {
  const asked = { shp: 0, dbf: 0 };
  const counted =
    (name: "shp" | "dbf"): ReadRange =>
    async (offset, length) => {
      const part = files[name].slice(offset, offset + length);
      asked[name] += part.length;
      return part;
    };
  const { shx, qix } = files;
  const file = await openShapefile(
    { shp: counted("shp"), shx, qix },
    conversion && { project: conversion.project },
  );
  const table = await openShapefile({ dbf: counted("dbf") });
  const toFile = conversion?.within(file.box ?? undefined).toFile;
  const isConverted = conversion !== undefined;
  const source = new PartShapes(file, new Budget(1e8), toFile, isConverted);
  Object.assign(asked, { shp: 0, dbf: 0 });
  return { asked, source, records: new Records({ file, table, source, toFile, isConverted }) };
}

async function whole() {
  const { shp, dbf } = plain;
  const file = await openShapefile({ shp, dbf }, { fields: [] });
  const shapes = [];
  for await (const { number, shape } of file.records()) {
    shapes.push(...(shape === null ? [] : prepare(number, shape)));
  }
  const table = await openShapefile({ dbf });
  return { records: new Records({ file, table, source: wholeShapes(shapes) }) };
}

type Asked = Omit<FeatureQuery, "layer" | "limit">;

/** The ids that a question should give, found without any index. */
function expected({ ids, bbox, sortBy = [] }: Asked): readonly string[] {
  const found = all.filter(
    ({ number, box, isDeleted }) =>
      !isDeleted &&
      (ids?.includes(String(number)) ?? true) &&
      (bbox === undefined || overlaps(box, bbox)),
  );
  const [sort] = sortBy;
  if (sort !== undefined) {
    const sign = sort.descending === true ? -1 : 1;
    const keyOf = ({ attributes }: (typeof all)[number]) =>
      sort.field === "NAME" ? attributes.NAME : attributes.SIZE;
    found.sort((a, b) => {
      const [x, y] = [keyOf(a), keyOf(b)];
      const order = x === y ? 0 : y === null || (x !== null && x < y) ? -1 : 1;
      return sign * order || a.number - b.number;
    });
  }
  return found.map(({ number }) => String(number));
}

const QUESTIONS: Readonly<Record<string, Asked>> = {
  everything: {},
  "a box": { bbox: [-20, -30, 40, 35] },
  "a box without anything": { bbox: [178, 88, 179, 89] },
  "the world": { bbox: [-180, -90, 180, 90] },
  // 6 is deleted, and the others are no ids.
  ids: { ids: ["700", "3", "3", "6", "1", "701", "0", "-1", "1.0", "03", "x", ""] },
  "ids in a box": {
    ids: all.map(({ number }) => String(number)).slice(100, 400),
    bbox: [0, 0, 90, 80],
  },
  "an order": { sortBy: [{ field: "SIZE" }] },
  "an order with equal values and nothing": { sortBy: [{ field: "NAME" }] },
  "the other way around, in a box": {
    sortBy: [{ field: "NAME", descending: true }],
    bbox: [-90, -80, 90, 80],
  },
};

describe.each([
  ["whole", whole],
  ["in parts", async () => inParts()],
  [
    "in parts, from another system",
    async () => inParts(write(sinusoidal.inverse), new Conversion(sinusoidal)),
  ],
])("the records of a file that is read %s", (_, open) => {
  it.each(Object.entries(QUESTIONS))(
    "are the right ones for %s, in pages",
    async (_name, asked) => {
      const { records } = await open();
      const right = expected(asked);
      for (const limit of [7, 300, 1000]) {
        const found: string[] = [];
        let more = true;
        while (more) {
          const query = {
            layer,
            ...asked,
            offset: found.length,
            limit,
            geometry: false,
            fields: [],
          };
          const page = await records.query(query, signal);
          expect(page.features).toHaveLength(Math.min(limit, right.length - found.length));
          found.push(...page.features.map(({ id }) => id));
          ({ more } = page);
        }
        expect(found).toEqual(right);
      }
      expect(await records.count({ layer, ...asked }, signal)).toBe(right.length);
    },
  );
});

describe("a record", () => {
  it("has the fields of the table with their types, and its geometry", async () => {
    const { records } = await inParts();
    expect(records.description).toEqual({
      fields: [
        { name: "NAME", type: "string" },
        { name: "SIZE", type: "integer" },
        { name: "BUILT", type: "date" },
        { name: "RATIO", type: "number" },
        { name: "OPEN", type: "boolean" },
        { name: "TEXT", type: "string" },
      ],
      filters: [],
    });
    const { features } = await records.query({ layer, ids: ["2"], limit: 5 }, signal);
    const [, second] = all;
    expect(features).toEqual([
      {
        id: "2",
        properties: second?.attributes,
        geometry: {
          type: "Polygon",
          // As GeoJSON has it, counterclockwise.
          coordinates: [expect.arrayContaining([...ringOf(second?.box ?? [0, 0, 0, 0])])],
        },
      },
    ]);
    const some = { layer, ids: ["2"], limit: 5, geometry: false, fields: ["SIZE"] };
    expect((await records.query(some, signal)).features).toEqual([
      { id: "2", properties: { SIZE: second?.attributes.SIZE }, geometry: null },
    ]);
  });

  it("is a point, or has no shape or no row", async () => {
    const { files } = writeShapefile({
      records: [{ shape: { type: "point", x: 1, y: 2 } }, { shape: null }],
    });
    const { shp = files.dbf } = files;
    const file = await openShapefile({ shp });
    const open = (table: OpenShapefile | undefined) =>
      new Records({ file, table, source: wholeShapes([]) });
    const records = open(undefined);
    expect(records.description).toEqual({ fields: [], geometryType: "Point", filters: [] });
    const point = { type: "Point", coordinates: [1, 2] };
    expect(await records.query({ layer, limit: 5 }, signal)).toEqual({
      features: [
        { id: "1", properties: {}, geometry: point },
        { id: "2", properties: {}, geometry: null },
      ],
      more: false,
    });
    const { files: longer } = writeShapefile({
      records: ["a", "b", "c"].map((A) => ({ shape: null, attributes: { A } })),
    });
    const { features } = await open(await openShapefile({ dbf: longer.dbf })).query(
      { layer, limit: 5 },
      signal,
    );
    expect(features.map(({ properties }) => properties["A"])).toEqual(["a", "b", "c"]);
    expect(features.map(({ geometry }) => geometry)).toEqual([point, null, null]);
  });
});

describe("records that are read in parts", () => {
  it("are read only as far as the page needs them", async () => {
    const { asked, records } = await inParts();
    await records.query({ layer, limit: 10 }, signal);
    expect(asked.dbf).toBeLessThan(plain.dbf.length / 5);
    expect(asked.shp).toBeLessThan(plain.shp.length / 5);
  });

  it("are not looked at again for the next page", async () => {
    const { asked, records } = await inParts();
    expect(await records.count({ layer }, signal)).toBe(expected({}).length);
    asked.dbf = 0;
    await records.count({ layer }, signal);
    expect(asked.dbf).toBe(0);
    await records.query({ layer, offset: 600, limit: 5, geometry: false }, signal);
    expect(asked.dbf).toBeLessThan(plain.dbf.length / 5);
  });

  it("use the shapes that the map has already", async () => {
    const { asked, records, source } = await inParts();
    const bbox: BoundingBox = [-20, -30, 40, 35];
    await source.near([-30, -40, 50, 45], signal, false);
    asked.shp = 0;
    expect(await records.count({ layer, bbox }, signal)).toBe(expected({ bbox }).length);
    expect(asked.shp).toBe(0);
  });

  it("are not read any more once nobody waits", async () => {
    const { records } = await inParts();
    const own = new AbortController();
    own.abort(new Error("enough"));
    await expect(records.count({ layer }, own.signal)).rejects.toThrow("enough");
    await expect(records.query({ layer, limit: 5 }, own.signal)).rejects.toThrow("enough");
  });
});
