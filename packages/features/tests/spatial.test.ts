import type { FeatureFilter, FeatureGeometry, FeatureSelection } from "@map-worker/core/plugin";
import { MemoryStore } from "@map-worker/features/store";
import { describe, expect, it } from "vitest";

import answers from "./spatial/answers.json" with { type: "json" };
import { GRID, PLACES, randomNumbers, SHAPES } from "./spatial/shapes.ts";

const { signal } = new AbortController();
const layer = "shapes";

/** A store whose ids are the names of the shapes. */
const storeOf = (shapes: Readonly<Record<string, FeatureGeometry | null>>): MemoryStore =>
  new MemoryStore([
    {
      name: layer,
      fields: [{ name: "even", type: "boolean" }],
      features: Object.entries(shapes).map(([id, geometry], index) => ({
        id,
        geometry,
        properties: { even: index % 2 === 0 },
      })),
    },
  ]);

const find = async (
  store: MemoryStore,
  filter: FeatureFilter,
  more: Partial<FeatureSelection> = {},
): Promise<readonly string[]> => {
  const { features } = await store.query({ layer, filter, limit: 1e6, ...more }, signal);
  return features.map(({ id }) => id);
};

const point = (x: number, y: number): FeatureGeometry => ({ type: "Point", coordinates: [x, y] });
const box = (west: number, south: number, east: number, north: number): FeatureGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [west, south],
      [east, south],
      [east, north],
      [west, north],
      [west, south],
    ],
  ],
});

/** On one side of the diagonal, with the corner that is given. */
const triangle = (x: number, y: number): FeatureGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [-12, -12],
      [24, 24],
      [x, y],
      [-12, -12],
    ],
  ],
});
const and = (...filters: readonly FeatureFilter[]): FeatureFilter => ({ op: "and", filters });
const or = (...filters: readonly FeatureFilter[]): FeatureFilter => ({ op: "or", filters });
/** What is below the diagonal, with one more corner near it. */
const bent = (x: number, y: number): FeatureGeometry => ({
  type: "Polygon",
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [x, y],
      [0, 0],
    ],
  ],
});

/** The names whose place in the list has a value that fits. */
const named = (
  names: readonly string[],
  values: readonly number[] | undefined,
  fits: (value: number) => boolean,
): readonly string[] => names.filter((_, index) => fits(values?.[index] ?? Number.NaN)).toSorted();

describe("spatial conditions of the memory store", () => {
  it("are among those that a layer says it has", () => {
    expect(storeOf({}).describe(layer)?.filters).toEqual(
      expect.arrayContaining(["intersects", "disjoint", "within", "contains", "dwithin"]),
    );
  });

  it("have the shapes that the answers of PostGIS are for", () => {
    expect(answers.names).toEqual(Object.keys(SHAPES));
    expect(answers.places).toEqual(Object.keys(PLACES));
  });

  it.each(Object.entries(SHAPES).map(([name, geometry], index) => ({ name, geometry, index })))(
    "find the same as PostGIS for: $name",
    async ({ geometry, index }) => {
      const store = storeOf(SHAPES);
      const { names, intersects, within } = answers;
      expect(await find(store, { op: "intersects", geometry })).toEqual(
        named(names, intersects[index], (value) => value === 1),
      );
      expect(await find(store, { op: "disjoint", geometry })).toEqual(
        named(names, intersects[index], (value) => value === 0),
      );
      expect(await find(store, { op: "contains", geometry })).toEqual(
        named(names, within[index], (value) => value === 1),
      );
      expect(await find(store, { op: "within", geometry })).toEqual(
        names.filter((_, other) => within[other]?.[index] === 1).toSorted(),
      );
    },
  );

  it("find the same as PostGIS for shapes on a grid, which often touch", async () => {
    const store = storeOf(GRID);
    const names = Object.keys(GRID);
    const { intersects, within } = answers.grid;
    const wrong: string[] = [];
    for (const [index, geometry] of Object.values(GRID).entries()) {
      const expected = {
        intersects: names.filter((_, other) => intersects[index]?.[other] === "1"),
        contains: names.filter((_, other) => within[index]?.[other] === "1"),
        within: names.filter((_, other) => within[other]?.[index] === "1"),
      };
      for (const op of ["intersects", "contains", "within"] as const) {
        const found = new Set(await find(store, { op, geometry }));
        const differs = names.filter((name) => found.has(name) !== expected[op].includes(name));
        wrong.push(...differs.map((name) => `${name} ${op} ${index}`));
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each(Object.entries(PLACES).map(([name, geometry], index) => ({ name, geometry, index })))(
    "find what is so many meters away: $name",
    async ({ geometry, index }) => {
      const store = storeOf(PLACES);
      const { places, distances } = answers;
      const row = distances[index];
      for (const distance of row ?? []) {
        // PostGIS has great circles between two positions, which are straight here.
        for (const meters of [distance * 0.998, distance * 1.002 + 0.01]) {
          expect(await find(store, { op: "dwithin", geometry, meters }), `${meters} m`).toEqual(
            named(places, row, (value) => value <= meters),
          );
        }
      }
    },
  );

  it("are exact about which side of a line a position is on", async () => {
    // The next numbers beside a position on the line, so near that the usual digits do not tell.
    const step = 2 ** -53;
    const store = storeOf({
      above: point(0.5, 0.5 + step),
      below: point(0.5 + step, 0.5),
      on: point(0.5, 0.5),
    });
    expect(await find(store, { op: "intersects", geometry: triangle(24, -12) })).toEqual([
      "below",
      "on",
    ]);
    expect(await find(store, { op: "intersects", geometry: triangle(-12, 24) })).toEqual([
      "above",
      "on",
    ]);
  });

  it("are exact about whether a line stays inside", async () => {
    // Each corner is as near to the diagonal as it can be, on one side of it or the other.
    const step = 2 ** -53;
    const diagonal: FeatureGeometry = {
      type: "LineString",
      coordinates: [
        [0, 0],
        [1, 1],
      ],
    };
    const store = storeOf({ diagonal });
    const inside = async (geometry: FeatureGeometry) => find(store, { op: "within", geometry });
    expect(await inside(bent(0.5, 0.5 + step))).toEqual(["diagonal"]);
    expect(await inside(bent(0.5, 0.5))).toEqual([]);
    expect(await inside(bent(0.5 + step, 0.5))).toEqual([]);
  });

  it("find the same for a shape with many positions as for its parts", async () => {
    const random = randomNumbers(11);
    const shapes = Object.fromEntries(
      Array.from({ length: 1500 }, (_, id) => {
        const [x, y, size] = [random() * 24 - 12, random() * 24 - 12, random() ** 4 * 4];
        return [`${id}`, id % 3 === 0 ? point(x, y) : box(x, y, x + size, y + size)];
      }),
    );
    const store = storeOf(shapes);
    const corners = Array.from({ length: 3000 }, (_, index) => {
      const angle = (index / 3000) * 2 * Math.PI;
      const radius = 8 + 2 * Math.sin(angle * 40);
      return [radius * Math.cos(angle), radius * Math.sin(angle)] as const;
    });
    const star: FeatureGeometry = {
      type: "Polygon",
      coordinates: [[...corners, ...corners.slice(0, 1)]],
    };
    const found = new Set<string>();
    for (const [index, corner] of corners.entries()) {
      if (index % 10 === 0) {
        // Ten corners at a time make a thin slice, from the middle.
        const slice = Array.from(
          { length: 11 },
          (_, more) => corners[(index + more) % corners.length] ?? corner,
        );
        const geometry = { type: "Polygon", coordinates: [[[0, 0], ...slice, [0, 0]]] } as const;
        for (const id of await find(store, { op: "intersects", geometry })) {
          found.add(id);
        }
      }
    }
    expect(found.size).toBeGreaterThan(100);
    expect(await find(store, { op: "intersects", geometry: star })).toEqual([...found].toSorted());
  });

  it("give the same with the feature and the geometry swapped", async () => {
    const random = randomNumbers(5);
    const position = () => [Math.round(random() * 8), Math.round(random() * 8)] as const;
    const shapes = Object.fromEntries(
      Array.from({ length: 60 }, (_, id) => {
        const [a, b, c] = [position(), position(), position()];
        const geometry: FeatureGeometry =
          id % 2 === 0
            ? { type: "LineString", coordinates: [a, b, c] }
            : { type: "Polygon", coordinates: [[a, b, c, a]] };
        return [`${id}`, geometry];
      }),
    );
    const store = storeOf(shapes);
    for (const filter of [
      (geometry: FeatureGeometry) => ({ op: "intersects", geometry }) as const,
      (geometry: FeatureGeometry) => ({ op: "dwithin", geometry, meters: 90_000 }) as const,
    ]) {
      const pairs = new Set<string>();
      for (const [name, geometry] of Object.entries(shapes)) {
        for (const id of await find(store, filter(geometry))) {
          pairs.add(`${name} ${id}`);
        }
      }
      const swapped = [...pairs].map((pair) => pair.split(" ").toReversed().join(" "));
      expect(new Set(swapped)).toEqual(pairs);
    }
  });

  it("find nothing in features without a geometry, nor with the opposite", async () => {
    const store = storeOf({
      none: null,
      empty: { type: "MultiPoint", coordinates: [] },
      here: point(1, 1),
    });
    const geometry = box(0, 0, 2, 2);
    const near = { op: "dwithin", geometry, meters: 10 } as const;
    const touches = { op: "intersects", geometry } as const;
    expect(await find(store, touches)).toEqual(["here"]);
    expect(await find(store, { op: "not", filter: touches })).toEqual(["empty"]);
    expect(await find(store, { op: "disjoint", geometry })).toEqual(["empty"]);
    expect(await find(store, near)).toEqual(["here"]);
    expect(await find(store, { op: "not", filter: near })).toEqual(["empty"]);
    expect(await find(store, { op: "within", geometry })).toEqual(["here"]);
    expect(await find(store, { op: "contains", geometry: point(1, 1) })).toEqual(["here"]);
    const empty = { type: "MultiPoint", coordinates: [] } as const;
    expect(await find(store, { op: "within", geometry: empty })).toEqual([]);
    expect(await find(store, { op: "contains", geometry: empty })).toEqual([]);
    expect(await find(store, { op: "intersects", geometry: empty })).toEqual([]);
    expect(await find(store, { op: "disjoint", geometry: empty })).toEqual(["empty", "here"]);
    expect(await find(store, { op: "dwithin", geometry: empty, meters: 1e9 })).toEqual([]);
  });

  it("can be combined with each other, and with ids, boxes and properties", async () => {
    const store = storeOf(
      Object.fromEntries(Array.from({ length: 9 }, (_, x) => [`${x}`, point(x, 0)])),
    );
    const between = (west: number, east: number): FeatureFilter => ({
      op: "intersects",
      geometry: box(west, -1, east, 1),
    });
    const even: FeatureFilter = { op: "=", field: "even", value: true };
    const text = async (filter: FeatureFilter, more?: Partial<FeatureSelection>) =>
      (await find(store, filter, more)).join("");
    expect(await text(and(between(1, 5), between(3, 8)))).toBe("345");
    expect(await text(and(between(0, 2), between(5, 8)))).toBe("");
    expect(await text(and(between(1, 5), even))).toBe("24");
    expect(await text(and())).toBe("012345678");
    expect(await text(or(between(0, 1), between(7, 8)))).toBe("0178");
    const long = storeOf({ long: box(0, 0, 9, 0.5), short: box(0, 0, 1, 0.5) });
    expect(await find(long, and(between(0, 1), between(7, 8)))).toEqual(["long"]);
    expect(await find(long, between(7, 8), { bbox: [0, 0, 1, 1] })).toEqual(["long"]);
    expect(await find(long, between(0, 1), { bbox: [7, 0, 8, 1] })).toEqual(["long"]);
    expect(await text(or(between(0, 1), even))).toBe("012468");
    expect(await text(or())).toBe("");
    expect(await text({ op: "not", filter: between(1, 7) })).toBe("08");
    expect(await text(between(1, 5), { ids: ["8", "4", "0"] })).toBe("4");
    expect(await text(between(1, 5), { bbox: [4, -1, 9, 1] })).toBe("45");
    expect(await store.count({ layer, filter: between(1, 5) }, signal)).toBe(5);
  });

  it("say which features a rule is for", async () => {
    const store = storeOf({ a: point(1, 1), b: point(3, 3), c: point(5, 5) });
    const filters: readonly FeatureFilter[] = [
      { op: "intersects", geometry: box(2, 2, 4, 4) },
      { op: "dwithin", geometry: point(0, 0), meters: 200_000 },
    ];
    for (let time = 0; time < 2; time += 1) {
      const [found] = await store.shapes(layer, [[0, 0, 9, 9]], signal, filters);
      expect(found?.map(({ id, rule }) => [id, rule])).toEqual([
        ["a", 1],
        ["b", 0],
      ]);
    }
  });

  it("refuse a geometry that cannot be read, and a distance that is none", async () => {
    const store = storeOf({});
    const bad = [
      { op: "intersects", geometry: point(Number.NaN, 0) },
      {
        op: "disjoint",
        geometry: { type: "Circle", coordinates: [] } as unknown as FeatureGeometry,
      },
      { op: "dwithin", geometry: point(0, 0), meters: -1 },
      { op: "dwithin", geometry: point(0, 0), meters: Number.NaN },
      { op: "dwithin", geometry: point(0, 0), meters: Infinity },
    ] as const;
    for (const filter of bad) {
      await expect(find(store, filter)).rejects.toMatchObject({
        code: "InvalidFilter",
        message: expect.stringContaining(`"${filter.op}"`),
      });
    }
  });

  it("let messages through while they look at many features, and can be stopped", async () => {
    // The box of each line has all of the edges of the geometry in it, so all are looked at.
    const store = storeOf(
      Object.fromEntries(
        Array.from({ length: 4000 }, (_, id): [string, FeatureGeometry] => [
          `${id}`,
          {
            type: "LineString",
            coordinates: [
              [0, id / 1e6],
              [1, 1],
            ],
          },
        ]),
      ),
    );
    const coordinates = Array.from({ length: 4000 }, (_, index) => [
      0.8 + index / 1e5,
      0.1 + (index % 2) / 10,
    ]);
    const geometry: FeatureGeometry = { type: "LineString", coordinates };
    const filter = { op: "intersects", geometry } as const;
    const abort = new AbortController();
    const query = store.query({ layer, filter, limit: 1 }, abort.signal);
    const channel = new MessageChannel();
    channel.port1.addEventListener("message", () => abort.abort(new Error("Stopped")));
    channel.port1.start();
    channel.port2.postMessage(undefined);
    await expect(query).rejects.toThrow("Stopped");
    channel.port1.close();
  });

  it("see the features as they were when the query began", async () => {
    const store = storeOf(
      Object.fromEntries(Array.from({ length: 3000 }, (_, id) => [`${id}`, point(id / 1e4, 0)])),
    );
    const geometry: FeatureGeometry = {
      type: "LineString",
      coordinates: Array.from({ length: 3000 }, (_, index) => [index / 1e4, 1 + (index % 2)]),
    };
    const counting = store.count(
      { layer, filter: { op: "dwithin", geometry, meters: 120_000 } },
      signal,
    );
    await store.edit([{ type: "delete", layer, id: "2999" }]);
    expect(await counting).toBe(3000);
    expect(await store.count({ layer }, signal)).toBe(2999);
  });
});
