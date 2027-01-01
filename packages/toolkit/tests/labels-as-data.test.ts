import { Proj4Projection } from "@mapez/mapi-proj4";
import type { PlacedLabel } from "@map-worker/core/plugin";
import {
  areaLabel,
  areaPainter,
  type DrawingView,
  labelsIn,
  labelsInWorlds,
  type MapLabel,
  placeLabels,
  projectionFrom,
  type Scale,
  symbolLabel,
} from "@map-worker/toolkit/drawing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { areaOf, type TestArea } from "./areas.ts";

/** 10 pixels for each degree. */
const SCALE: Scale = { crs: "EPSG:4326", resolution: 0.1 };

const measureText = (text: string) => ({ width: 12 * text.length - 3 });

// Node.js has no canvas. Here, each letter is 12 pixels wide, and the light edge has 3 in all.
beforeAll(() => {
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => ({ measureText });
    },
  );
});
afterAll(() => vi.unstubAllGlobals());

/** An image of some degrees at the scale, or at another one. */
const viewOf = (bbox: DrawingView["bbox"], { crs, resolution, projection }: Scale = SCALE) => ({
  crs,
  projection,
  bbox,
  width: Math.round((bbox[2] - bbox[0]) / resolution),
  height: Math.round((bbox[3] - bbox[1]) / resolution),
  pixelRatio: 1,
});
const ALL = viewOf([-20, -20, 20, 20]);

const listed = (
  labels: readonly MapLabel[],
  view: DrawingView = ALL,
  scale: Scale = SCALE,
): readonly PlacedLabel[] => labelsIn({ labels, scale, spots: placeLabels(labels, scale) }, view);

const idsOf = (labels: readonly PlacedLabel[]): readonly string[] => labels.map(({ id }) => id);
const area = (more: TestArea = {}): MapLabel => areaLabel(areaOf(more));
/** A symbol of 20 pixels with its middle at the place, and a text of 36 by 16 pixels. */
const symbol = (id: string, at: readonly [number, number], text = "ABC"): MapLabel =>
  symbolLabel({ id, text, color: "#123456", order: 0, at, box: [-10, -10, 10, 10] });

describe("the texts of an image as data", () => {
  it("have all that is needed to draw them", () => {
    expect(listed([symbol("a", [0, 0], "ABC\nD")])).toEqual([
      {
        id: "a",
        text: "ABC\nD",
        font: "600 11px Helvetica, Arial, sans-serif",
        lineHeight: 13,
        color: "#123456",
        halo: { color: "#ffffff", width: 3 },
        size: { width: 36, height: 29 },
        order: 0,
        spots: [
          { at: [0, 0], x: 30, y: 0 },
          { at: [0, 0], x: -30, y: 0 },
          { at: [0, 0], x: 0, y: -26.5 },
          { at: [0, 0], x: 0, y: 26.5 },
        ],
        chosen: 0,
      },
    ]);
  });

  it("are chosen where they are drawn", () => {
    const labels = Array.from({ length: 300 }, (_, index) =>
      symbol(`s${index}`, [((index * 7919) % 400) / 10 - 20, ((index * 104_729) % 400) / 10 - 20]),
    );
    const spots = placeLabels(labels, SCALE);
    const all = labelsIn({ labels, scale: SCALE, spots }, viewOf([-30, -30, 30, 30]));
    expect(spots.size).toBeGreaterThan(20);
    expect(
      new Map(
        all.flatMap(({ id, spots: own, chosen = -1 }) => (chosen < 0 ? [] : [[id, own[chosen]]])),
      ),
    ).toEqual(new Map(spots));
    // Those without room are there as well, for an application that has less on its map.
    expect(all.length).toBeGreaterThan(spots.size);
  });

  it("only have the places that no symbol covers", () => {
    const [first] = listed([symbol("a", [0, 0]), symbol("b", [3, 0], "")]);
    expect(first?.spots.map(({ x }) => x)).toEqual([-30, 0, 0]);
    expect(first?.chosen).toBe(0);
  });

  it("only have the places where an area has room, and are not there without one", () => {
    // The text is 60 pixels wide, and the square 200.
    const [first] = listed([area()]);
    expect(first?.spots.length).toBeGreaterThan(1);
    for (const { at } of first?.spots ?? []) {
      expect(Math.abs(at[0])).toBeLessThanOrEqual(7);
    }
    const far: Scale = { ...SCALE, resolution: 0.4 };
    expect(listed([area()], viewOf([-20, -20, 20, 20], far), far)).toEqual([]);
    expect(listed([area({ text: "" })])).toEqual([]);
  });

  it("say which goes first, also when that is the size of the area", () => {
    const small = [
      [-4, -2],
      [4, -2],
      [4, 2],
      [-4, 2],
      [-4, -2],
    ] as const;
    const [large, second] = listed([area({ id: "large" }), area({ id: "small", area: small })]);
    expect([large?.id, second?.id]).toEqual(["large", "small"]);
    expect(Number(second?.order)).toBeLessThan(Number(large?.order));
  });

  it("are those that reach into the image, and the same in the one beside it", () => {
    const labels = [symbol("a", [0, 0]), symbol("b", [15, 0]), symbol("c", [0, 15])];
    // The text of "a" goes from 1.2 to 4.8 degrees, and to the left it goes to -4.8.
    const left = listed(labels, viewOf([-10, -5, 2, 5]));
    const right = listed(labels, viewOf([2, -5, 14, 5]));
    expect([idsOf(left), idsOf(right)]).toEqual([["a"], ["a", "b"]]);
    expect(left[0]).toEqual(right[0]);
    expect(listed(labels, viewOf([5, -5, 10, 5]))).toEqual([]);
  });

  it("are found near the largest scale too, and with more pixels", () => {
    const resolution = 156_543.033_928_040_97 / 2 ** 20;
    const [x, y] = [945_000, 5_990_000];
    const [longitude, latitude] = [
      (x / 20_037_508.342789244) * 180,
      (Math.atan(Math.sinh(y / 6_378_137)) * 180) / Math.PI,
    ];
    const scale: Scale = { crs: "EPSG:3857", resolution: Number(resolution.toPrecision(6)) };
    const view = viewOf([x, y - 20, x + 20, y + 20], { crs: "EPSG:3857", resolution });
    const sharp = { ...view, width: view.width * 2, height: view.height * 2, pixelRatio: 2 };
    const labels = [symbol("a", [longitude, latitude])];
    expect(idsOf(listed(labels, view, scale))).toEqual(["a"]);
    expect(idsOf(listed(labels, sharp, scale))).toEqual(["a"]);
  });

  it("are not there beyond the edge of a map", () => {
    const projection = projectionFrom(new Proj4Projection("+proj=ortho +lat_0=0 +lon_0=0"));
    const scale: Scale = { crs: "", projection, resolution: 20_000 };
    const view = viewOf([-7e6, -7e6, 7e6, 7e6], scale);
    expect(
      idsOf(listed([symbol("here", [10, 10]), symbol("behind", [170, 10])], view, scale)),
    ).toEqual(["here"]);
  });
});

describe("the painter of areas", () => {
  it("gives its texts as data", () => {
    const painter = areaPainter();
    expect(painter.labels?.(ALL)).toEqual([]);
    painter.show([areaOf({ id: "a" }), areaOf({ id: "b", text: "" })]);
    expect(painter.labels?.(ALL)).toMatchObject([{ id: "a", text: "FLOOD", chosen: 0 }]);
    painter.show([areaOf({ id: "c" })]);
    expect(idsOf(painter.labels?.(ALL) ?? [])).toEqual(["c"]);
  });
});

describe("the texts of a map that shows the world more than once", () => {
  it("are there once, also at 180 degrees", async () => {
    const labels = [symbol("west", [-179, 0]), symbol("east", [178, 0]), symbol("far", [0, 0])];
    const layout = { labels, scale: SCALE, spots: placeLabels(labels, SCALE) };
    const found = await labelsInWorlds(viewOf([170, -10, 190, 10]), (view) =>
      labelsIn(layout, view),
    );
    expect(idsOf(found).toSorted()).toEqual(["east", "west"]);
    const wide = await labelsInWorlds(viewOf([-400, -10, 400, 10]), (view) =>
      labelsIn(layout, view),
    );
    expect(idsOf(wide).toSorted()).toEqual(["east", "far", "west"]);
  });
});
