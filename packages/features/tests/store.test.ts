import type {
  FeatureEdit,
  FeatureFilter,
  FeatureGeometry,
  MapFeature,
} from "@map-worker/core/plugin";
import { MemoryStore } from "@map-worker/features/store";
import { describe, expect, it } from "vitest";

const { signal } = new AbortController();
const at = (x: number, y: number): FeatureGeometry => ({ type: "Point", coordinates: [x, y] });
const square = (x: number, y: number, size: number): FeatureGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [x, y],
      [x + size, y],
      [x + size, y + size],
      [x, y + size],
      [x, y],
    ],
  ],
});

const TOWNS: readonly MapFeature[] = [
  { id: "a", geometry: at(1, 1), properties: { name: "Alp", people: 100, since: "2001-01-01" } },
  { id: "b", geometry: at(2, 2), properties: { name: "Bel", people: 300, since: "1999-01-01" } },
  { id: "c", geometry: at(3, 3), properties: { name: "Alba", people: null, since: null } },
  { id: "d", geometry: null, properties: { name: "Dun", people: 200, since: "2010-05-05" } },
];

const start = (features = TOWNS): MemoryStore =>
  new MemoryStore([
    {
      name: "towns",
      fields: [
        { name: "name", type: "string", required: true },
        { name: "people", type: "integer" },
        { name: "since", type: "date" },
      ],
      features,
    },
  ]);

const layer = "towns";
const over = (value: number): FeatureFilter => ({ op: ">", field: "people", value });
const ids = (found: readonly { readonly id: string }[]): string =>
  found.map(({ id }) => id).join("");
const find = async (store: MemoryStore, filter: FeatureFilter): Promise<string> =>
  ids((await store.query({ layer, limit: 99, filter }, signal)).features);

describe("a query of the memory store", () => {
  it("gives the features as they were, whatever their geometry", async () => {
    const line = [
      [0, 0],
      [1, 2],
    ];
    const geometries: readonly (FeatureGeometry | null)[] = [
      at(1, 2),
      { type: "LineString", coordinates: line },
      { type: "MultiPoint", coordinates: line },
      { type: "MultiLineString", coordinates: [line, line] },
      square(0, 0, 1),
      { type: "MultiPolygon", coordinates: [[line, line], [line]] },
      { type: "MultiPoint", coordinates: [] },
      null,
    ];
    const features = geometries.map((geometry, index) => ({
      id: `${index}`,
      geometry,
      properties: { name: "x", people: 1, since: null },
    }));
    const page = await start(features).query({ layer, limit: 99 }, signal);
    expect(page).toEqual({ features, more: false });
  });

  it("has pages, by id or in the order that is asked for", async () => {
    const store = start(TOWNS.toReversed());
    const page = async (more: object) => {
      const { features, more: rest } = await store.query({ layer, limit: 2, ...more }, signal);
      return [ids(features), rest];
    };
    expect(await page({})).toEqual(["ab", true]);
    expect(await page({ offset: 2 })).toEqual(["cd", false]);
    expect(await page({ offset: 9 })).toEqual(["", false]);
    expect(await page({ sortBy: [{ field: "people" }], limit: 9 })).toEqual(["adbc", false]);
    expect(await page({ sortBy: [{ field: "since", descending: true }], limit: 9 })).toEqual([
      "cdab",
      false,
    ]);
  });

  it("can leave out fields and geometries", async () => {
    const { features } = await start().query(
      { layer, limit: 1, fields: ["people"], geometry: false },
      signal,
    );
    expect(features).toEqual([{ id: "a", geometry: null, properties: { people: 100 } }]);
  });

  it("looks for ids and boxes, whose edges belong to them", async () => {
    const store = start();
    const some = async (more: object) =>
      ids((await store.query({ layer, limit: 9, ...more }, signal)).features);
    expect(await some({ ids: ["c", "a", "x"] })).toBe("ac");
    expect(await some({ bbox: [1, 1, 2, 2] })).toBe("ab");
    expect(await some({ bbox: [1.1, 0, 9, 9], ids: ["a", "b"] })).toBe("b");
    expect(await store.count({ layer, bbox: [0, 0, 2.5, 2.5] }, signal)).toBe(2);
  });

  it("compares numbers, text and dates, and finds nothing in what is null", async () => {
    const store = start();
    expect(await find(store, { op: ">", field: "people", value: 100 })).toBe("bd");
    expect(await find(store, { op: "<=", field: "people", value: 200 })).toBe("ad");
    expect(await find(store, { op: "<>", field: "people", value: 100 })).toBe("bd");
    expect(await find(store, { op: "=", field: "name", value: "Bel" })).toBe("b");
    expect(await find(store, { op: ">=", field: "since", value: new Date("2001-01-01") })).toBe(
      "ad",
    );
    expect(await find(store, { op: "<", field: "since", value: "2000-01-01" })).toBe("b");
    expect(await find(store, { op: "isNull", field: "people" })).toBe("c");
    expect(await find(store, { op: "=", field: "people", value: "100" })).toBe("a");
    await expect(find(store, { op: "=", field: "people", value: "many" })).rejects.toMatchObject({
      code: "InvalidFilter",
    });
  });

  it("combines conditions as SQL does", async () => {
    const store = start();
    const many: FeatureFilter = { op: ">", field: "people", value: 150 };
    const alps: FeatureFilter = { op: "like", field: "name", pattern: "Al%" };
    expect(await find(store, { op: "and", filters: [many, alps] })).toBe("");
    expect(await find(store, { op: "or", filters: [many, alps] })).toBe("abcd");
    // Nobody knows whether `c` has more than 150.
    expect(await find(store, { op: "not", filter: many })).toBe("a");
    expect(await find(store, { op: "not", filter: { op: "not", filter: many } })).toBe("bd");
  });

  it("takes only % and _ as special in a pattern", async () => {
    const names = ["a.c", "abc", "a\nc", "xabc"];
    const store = start(
      names.map((name, id) => ({ id: `${id}`, geometry: null, properties: { name } })),
    );
    const like = (pattern: string) => find(store, { op: "like", field: "name", pattern });
    expect(await like("a.c")).toBe("0");
    expect(await like("a_c")).toBe("012");
    expect(await like("%bc")).toBe("13");
  });

  it("finds the same in a box as looking at each feature does", async () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const boxes = Array.from({ length: 400 }, () => {
      const size = 180 * random() ** 6;
      return [random() * (360 - size) - 180, random() * (180 - size) - 90, size] as const;
    });
    const store = start(
      boxes.map(([x, y, size], id) => ({
        id: `${id}`,
        geometry: square(x, y, size),
        properties: { name: "x" },
      })),
    );
    for (const [x, y, size] of [[-180, -90, 360], [0, 0, 0], ...boxes.slice(0, 60)] as const) {
      const expected = boxes.filter(
        ([bx, by, b]) => bx <= x + size && bx + b >= x && by <= y + size && by + b >= y,
      ).length;
      expect(await store.count({ layer, bbox: [x, y, x + size, y + size] }, signal)).toBe(expected);
    }
  });
});

describe("the shapes of the memory store", () => {
  it("are given for each box, in the order in which they were added", async () => {
    const store = start(TOWNS.toReversed());
    const found = await store.shapes(
      layer,
      [
        [0, 0, 9, 9],
        [2, 2, 2, 2],
        [7, 7, 8, 8],
      ],
      signal,
    );
    expect(found.map(ids)).toEqual(["cba", "b", ""]);
    // Little-endian, a point, and its two coordinates.
    expect(found[1]?.[0]?.wkb).toHaveLength(21);
    expect([...(found[1]?.[0]?.wkb.slice(0, 5) ?? [])]).toEqual([1, 1, 0, 0, 0]);
  });

  it("say which filter they are the first to fit, and are left out when they fit none", async () => {
    const box = [[0, 0, 9, 9]] as const;
    const fits = async (...filters: readonly (FeatureFilter | undefined)[]) =>
      (await start().shapes(layer, box, signal, filters))[0]?.map(({ id, rule }) => [id, rule]);
    expect(await fits(over(200), over(50))).toEqual([
      ["a", 1],
      ["b", 0],
    ]);
    // There is no number of people for `c`, which only the rest has.
    expect(await fits(over(200), undefined, over(0))).toEqual([
      ["a", 1],
      ["b", 0],
      ["c", 1],
    ]);
    expect(await fits()).toEqual([]);
    expect((await start().shapes(layer, box, signal))[0]?.map(({ rule }) => rule)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

describe("edits in the memory store", () => {
  it("say where something has changed", async () => {
    const store = start();
    const answer = await store.edit([
      { type: "insert", layer, feature: { geometry: square(5, 5, 1), properties: { name: "E" } } },
      { type: "update", layer, id: "a", geometry: at(8, 8), properties: { people: 1 } },
      { type: "delete", layer, id: "b" },
      { type: "update", layer, id: "d", properties: { people: 7 } },
    ]);
    const [inserted, ...others] = answer.ids;
    expect(others).toEqual(["a", "b", "d"]);
    expect(answer.changed).toEqual([
      { layer, bbox: [5, 5, 6, 6] },
      { layer, bbox: [1, 1, 1, 1] },
      { layer, bbox: [8, 8, 8, 8] },
      { layer, bbox: [2, 2, 2, 2] },
    ]);
    const { features } = await store.query({ layer, limit: 9 }, signal);
    expect(features).toHaveLength(4);
    expect(features.find(({ id }) => id === "a")).toEqual({
      id: "a",
      geometry: at(8, 8),
      properties: { name: "Alp", people: 1, since: "2001-01-01" },
    });
    expect(features.find(({ id }) => id === inserted)?.properties).toEqual({
      name: "E",
      people: null,
      since: null,
    });
    expect(await store.count({ layer, bbox: [0, 0, 4, 4] }, signal)).toBe(1);
  });

  it("make ids that nothing has or had", async () => {
    const store = start([{ id: "1", geometry: null, properties: { name: "x" } }]);
    const insert = async () =>
      (
        await store.edit([
          { type: "insert", layer, feature: { geometry: null, properties: { name: "y" } } },
        ])
      ).ids[0] ?? "";
    const first = await insert();
    await store.edit([{ type: "delete", layer, id: first }]);
    expect(new Set(["1", first, await insert()]).size).toBe(3);
  });

  it("do not use the id of a feature again that was deleted", async () => {
    const store = start(
      ["1", "2", "x"].map((id) => ({ id, geometry: null, properties: { name: id } })),
    );
    const insert: FeatureEdit = {
      type: "insert",
      layer,
      feature: { geometry: null, properties: { name: "y" } },
    };
    const { ids: made } = await store.edit([{ type: "delete", layer, id: "2" }, insert, insert]);
    expect(made).toEqual(["2", "3", "4"]);
  });

  it.each([
    ["FeatureNotFound", { type: "delete", layer, id: "x" }],
    ["FeatureNotFound", { type: "update", layer, id: "x", properties: {} }],
    ["InvalidFeature", { type: "update", layer, id: "b", properties: { people: "many" } }],
    ["InvalidFeature", { type: "update", layer, id: "b", properties: { people: 1.5 } }],
    ["InvalidFeature", { type: "update", layer, id: "b", properties: { since: "soon" } }],
    ["InvalidFeature", { type: "update", layer, id: "b", properties: { name: null } }],
    ["InvalidFeature", { type: "update", layer, id: "b", geometry: at(Number.NaN, 1) }],
    ["InvalidFeature", { type: "insert", layer, feature: { geometry: null, properties: {} } }],
    [
      "InvalidFeature",
      { type: "insert", layer, feature: { id: "b", geometry: null, properties: { name: "x" } } },
    ],
  ] as const)("change nothing when one of them is refused: %s %o", async (code, bad) => {
    const store = start();
    const before = await store.query({ layer, limit: 9 }, signal);
    const order = await store.shapes(layer, [[0, 0, 9, 9]], signal);
    await expect(
      store.edit([
        { type: "delete", layer, id: "a" },
        { type: "update", layer, id: "c", geometry: at(9, 9), properties: { people: 3 } },
        { type: "insert", layer, feature: { id: "n", geometry: null, properties: { name: "n" } } },
        bad,
      ]),
    ).rejects.toMatchObject({ code, layer });
    expect(await store.query({ layer, limit: 9 }, signal)).toEqual(before);
    expect(await store.shapes(layer, [[0, 0, 9, 9]], signal)).toEqual(order);
  });
});

describe("fields that are added to the memory store", () => {
  it("come after the others, and are null in the features that are there", async () => {
    const store = start();
    const before = store.describe(layer);
    store.addFields(layer, [{ name: "river", type: "string" }]);
    expect(store.describe(layer)?.fields.map(({ name }) => name)).toEqual([
      "name",
      "people",
      "since",
      "river",
    ]);
    // What was given before is not changed.
    expect(before?.fields).toHaveLength(3);
    const { features } = await store.query({ layer, limit: 1 }, signal);
    expect(features[0]?.properties).toEqual({
      name: "Alp",
      people: 100,
      since: "2001-01-01",
      river: null,
    });
  });

  it("can be used by new features, edits and filters", async () => {
    const store = start();
    store.addFields(layer, [{ name: "river", type: "string" }]);
    await store.edit([
      { type: "insert", layer, feature: { geometry: null, properties: { name: "E", river: "x" } } },
      { type: "update", layer, id: "a", properties: { river: "x" } },
    ]);
    expect(
      await store.count({ layer, filter: { op: "=", field: "river", value: "x" } }, signal),
    ).toBe(2);
    expect(await find(store, { op: "isNull", field: "river" })).toBe("bcd");
    await expect(
      store.edit([{ type: "update", layer, id: "a", properties: { river: 1 } }]),
    ).rejects.toMatchObject({ code: "InvalidFeature" });
  });

  it.each([
    ["is there already", [{ name: "people", type: "string" }]],
    [
      "is there already",
      [
        { name: "new", type: "string" },
        { name: "new", type: "string" },
      ],
    ],
    ["cannot be required", [{ name: "new", type: "string", required: true }]],
  ] as const)("are all refused when one of them %s", (message, fields) => {
    const store = start();
    expect(() => store.addFields(layer, [{ name: "good", type: "string" }, ...fields])).toThrow(
      message,
    );
    expect(store.describe(layer)?.fields).toHaveLength(3);
  });

  it("need a layer that is there", () => {
    expect(() => start().addFields("x", [])).toThrow(
      expect.objectContaining({ code: "LayerNotDefined" }),
    );
  });
});
