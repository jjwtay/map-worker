import { Proj4Projection } from "@mapez/mapi-proj4";
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type DrawingView,
  idsInWorlds,
  pixelsOf,
  type PreparedShape,
  prepareShape,
  projectionFrom,
  projectionOf,
  SeenArea,
  toDegrees,
  visibleShape,
  walkWkb,
  worldsOf,
} from "@map-worker/toolkit/drawing";
import { describe, expect, it, vi } from "vitest";

const DEGREE = 20_037_508.342789244 / 180;
/** An image of 100 pixels, from one longitude to another. */
const viewOf = (west: number, east: number, crs = "EPSG:4326"): DrawingView => {
  const unit = crs === "EPSG:4326" ? 1 : DEGREE;
  const bbox: BoundingBox = [west * unit, -10 * unit, east * unit, 10 * unit];
  return { crs, bbox, width: 100, height: 100, pixelRatio: 1 };
};
/** What each world is asked for, in degrees. */
const asked = (view: DrawingView): readonly (readonly number[])[] =>
  worldsOf(view).map((world) => {
    const [west, , east] = toDegrees(projectionOf(world), world.bbox, 0);
    return [Math.round(west * 1e6) / 1e6, Math.round(east * 1e6) / 1e6];
  });

describe("a map that has gaps between the copies of the world", () => {
  it.each(["+proj=moll", "+proj=robin", "+proj=sinu", "+proj=merc"])(
    "keeps what ends at 180 degrees on its side with %s",
    (definition) => {
      const projection = projectionFrom(new Proj4Projection(`${definition} +datum=WGS84`));
      const bbox: BoundingBox = [-6e7, -9e6, 6e7, 9e6];
      const worlds = worldsOf({
        crs: "",
        projection,
        bbox,
        width: 1200,
        height: 180,
        pixelRatio: 1,
      });
      expect(worlds.length).toBeGreaterThan(2);
      for (const { projection: { project } = projection } of worlds) {
        // The degree beside it is at most 111 kilometers away.
        expect(Math.abs(project(-180, 70)[0] - project(-179, 70)[0])).toBeLessThan(2e5);
        expect(Math.abs(project(180, 70)[0] - project(179, 70)[0])).toBeLessThan(2e5);
        // All of the world is as wide as in the first one.
        expect(project(180, 70)[0] - project(-180, 70)[0]).toBeCloseTo(
          projection.project(180, 70)[0] - projection.project(-180, 70)[0],
          3,
        );
      }
    },
  );
});

describe("the worlds of an image", () => {
  it("are only the one that it is in, away from 180 degrees", () => {
    const view = viewOf(0, 10);
    expect(worldsOf(view)).toEqual([view]);
    expect(worldsOf(view)[0]).toBe(view);
  });

  it.each(["EPSG:4326", "EPSG:3857"])("are both at 180 degrees, in %s", (crs) => {
    expect(asked(viewOf(170, 190, crs))).toEqual([
      [170, 190],
      [-190, -170],
    ]);
    expect(asked(viewOf(-190, -170, crs))).toEqual([
      [170, 190],
      [-190, -170],
    ]);
  });

  it("are the next one, and that in which features can go on past 180 degrees", () => {
    expect(asked(viewOf(200, 201))).toEqual([
      [200, 201],
      [-160, -159],
    ]);
    expect(asked(viewOf(740, 741))).toEqual([
      [740, 741],
      [20, 21],
    ]);
  });

  it("are both beside the line as well, for what reaches over it", () => {
    expect(asked(viewOf(170, 180))).toEqual([
      [170, 180],
      [-190, -180],
    ]);
  });

  it("put the same place of the earth on both sides", () => {
    const [here, there] = worldsOf(viewOf(170, 190)).map((world) => pixelsOf(world));
    expect(here?.(175, 0)).toEqual([25, 50]);
    expect(there?.(-175, 0)).toEqual([75, 50]);
  });

  it("are two on every map around the Pacific", () => {
    const projection = projectionFrom(
      new Proj4Projection("+proj=merc +lon_0=150 +datum=WGS84 +units=m"),
    );
    const [left] = projection.project(100, 0);
    const [right] = projection.project(200, 0);
    const bbox: BoundingBox = [left, -5e6, right, 5e6];
    const view = { crs: "EPSG:3832", projection, bbox, width: 100, height: 100, pixelRatio: 1 };
    expect(asked(view)).toEqual([
      [100, 200],
      [-260, -160],
    ]);
  });

  it("is only one on a map that does not repeat the world", () => {
    const projection = projectionFrom(new Proj4Projection("EPSG:5041"));
    const bbox: BoundingBox = [0, 0, 4e6, 4e6];
    const view = { crs: "EPSG:5041", projection, bbox, width: 100, height: 100, pixelRatio: 1 };
    expect(worldsOf(view)).toEqual([view]);
  });
});

/** The pixels of all positions of a shape, for each world that draws it. */
const drawnIn = (shape: PreparedShape | undefined, view: DrawingView) =>
  worldsOf(view).flatMap((world): readonly (readonly number[])[] => {
    const { wkb } = (shape && visibleShape(shape, new SeenArea(world, world.bbox, 0))) ?? {};
    if (wkb === undefined) {
      return [];
    }
    const x: number[] = [];
    const add = (longitude: number, latitude: number): void => {
      x.push(Math.round(pixelsOf(world)(longitude, latitude)[0]));
    };
    walkWkb(wkb, { point: add, begin: add, lineTo: add, close: () => {} });
    return [x];
  });

const square = (west: number, east: number, half: number) =>
  [west, -half, east, -half, east, half, west, half, west, -half] as const;

describe("a shape that is on both sides of 180 degrees", () => {
  /** From 170 to -170 degrees, which is 20 degrees and not 340. */
  const line = prepareShape(
    "line",
    { positions: Float64Array.of(170, 0, -170, 0), parts: Uint32Array.of(0) },
    { canCrossSeam: true },
  );

  it("is drawn once where both worlds have it", () => {
    expect(drawnIn(line, viewOf(160, 200))).toEqual([[25, 75]]);
    expect(drawnIn(line, viewOf(-200, -160))).toEqual([[25, 75]]);
  });

  it("is there next to the line and past it", () => {
    expect(drawnIn(line, viewOf(165, 175))).toEqual([[50, 250]]);
    expect(drawnIn(line, viewOf(185, 195))).toEqual([[-150, 50]]);
  });

  it("is there in each world that an image shows whole", () => {
    // From 170 to 190, and from 530 to 550.
    expect(drawnIn(line, viewOf(160, 560)).flat()).toEqual([3, 8, 93, 98]);
  });

  it("has its holes in the same world, on whichever side they are", () => {
    const area = prepareShape(
      "area",
      {
        positions: Float64Array.of(...square(170, -170, 9), ...square(-176, -174, 1)),
        parts: Uint32Array.of(0, 5),
      },
      { canCrossSeam: true },
    );
    const [ring, hole] = [
      [25, 75, 75, 25, 25],
      [60, 65, 65, 60, 60],
    ] as const;
    expect(drawnIn(area, viewOf(160, 200))).toEqual([[...ring, ...hole]]);
    expect(drawnIn(area, viewOf(-200, -160))).toEqual([[...ring, ...hole]]);
  });

  it("is drawn as often as a layer has it", () => {
    const [world] = worldsOf(viewOf(160, 200));
    const area = world && new SeenArea(world, world.bbox, 0);
    expect(line && area && visibleShape(line, area)).toBeDefined();
    expect(line && area && visibleShape(line, area)).toBeDefined();
  });
});

describe("a click in several worlds", () => {
  it("finds each feature once, those of the last world first, and not too many", async () => {
    const found = [
      ["a", "b"],
      ["b", "c", "d"],
    ] as const;
    let world = 1;
    const find = vi.fn<(view: DrawingView, count: number) => Promise<readonly string[]>>(
      async () => found[world--] ?? [],
    );
    expect(await idsInWorlds(viewOf(170, 190), 9, find)).toEqual(["b", "c", "d", "a"]);
    world = 1;
    expect(await idsInWorlds(viewOf(170, 190), 3, find)).toEqual(["b", "c", "d"]);
    expect(find).toHaveBeenCalledTimes(3);
    const one = viewOf(0, 10);
    await idsInWorlds(one, 5, find);
    expect(find).toHaveBeenLastCalledWith(one, 5);
  });
});
