import { Proj4Projection } from "@mapez/mapi-proj4";
import type { RenderRequest } from "@map-worker/core/plugin";
import type { Projections } from "@map-worker/toolkit";
import { MapSystems, type Projection, projectionOf } from "@map-worker/toolkit/drawing";
import { describe, expect, expectTypeOf, it } from "vitest";

const moduleOf = (code: string): string => `data:text/javascript,${encodeURIComponent(code)}`;
/** A projection of an application, whose units are tenths of a degree. */
const TENTHS = `{
  worldWidth: 3600,
  project: ({ lat, lng }) => ({ x: 10 * lng, y: 10 * lat }),
  unproject: ({ x, y }) => ({ lng: x / 10, lat: y / 10 }),
}`;
const BUILT_IN = ["EPSG:3857", "EPSG:4326", "CRS:84", "EPSG:900913", "EPSG:102100"];

const request: RenderRequest = {
  layer: "towns",
  crs: "EPSG:5041",
  bbox: [0, 0, 4_000_000, 4_000_000],
  width: 100,
  height: 100,
  pixelRatio: 1,
};
const proj4: Projections = (definition) => new Proj4Projection(definition);
const NONE: Projections = () => undefined;

describe("the systems that a plugin can draw in", () => {
  it("are web mercator and degrees without an application, with their other names", () => {
    const systems = new MapSystems();
    expect(systems.names).toEqual(BUILT_IN);
    expect(systems.projections).toBeUndefined();
    const place = (crs: string) => projectionOf(systems.viewOf({ ...request, crs })).project(8, 47);
    expect(place("CRS:84")).toEqual([8, 47]);
    expect(place("EPSG:900913")).toEqual(place("EPSG:3857"));
    expect(place("EPSG:102100")).toEqual(place("EPSG:3857"));
  });

  it("are also those that the application lists", () => {
    const systems = new MapSystems({ projections: proj4, crs: ["EPSG:5041", "EPSG:5042"] });
    expect(systems.names).toEqual([...BUILT_IN, "EPSG:5041", "EPSG:5042"]);
    const view = systems.viewOf(request);
    expectTypeOf(view).toExtend<RenderRequest & { readonly projection: Projection }>();
    expect(view).toMatchObject(request);
    const [x, y] = view.projection.project(0, 90);
    expect([x, y]).toEqual([expect.closeTo(2_000_000, 3), expect.closeTo(2_000_000, 3)]);
    // It is made once, and not for each image.
    expect(systems.viewOf(request).projection).toBe(view.projection);
  });

  it("keep what is built in, and have each name once", () => {
    const systems = new MapSystems({
      projections: proj4,
      crs: ["EPSG:3857", "EPSG:5041", "EPSG:5041"],
    });
    expect(systems.names).toEqual([...BUILT_IN, "EPSG:5041"]);
    const { projection } = systems.viewOf({ ...request, crs: "EPSG:3857" });
    expect(projection).toBe(projectionOf({ crs: "EPSG:3857" }));
  });

  it("are an error with the name when the application does not know one", () => {
    expect(() => new MapSystems({ projections: NONE, crs: ["EPSG:2056"] })).toThrow(
      'The projections do not know the coordinate system "EPSG:2056"',
    );
    expect(() => new MapSystems({ projections: proj4, crs: ["EPSG:2056"] })).toThrow(
      /projections failed for the coordinate system "EPSG:2056": ./,
    );
  });

  it("have no projection for a system that is not in the list", () => {
    expect(() => new MapSystems().viewOf(request)).toThrow('"EPSG:5041" is not possible');
  });
});

describe("the module of an application", () => {
  it("has the function as its default export, and the list as crs", async () => {
    const url = moduleOf(`export const crs = ["OWN:1"]; export default () => (${TENTHS});`);
    const systems = await MapSystems.open(url);
    expect(systems.names).toEqual([...BUILT_IN, "OWN:1"]);
    expect(systems.viewOf({ ...request, crs: "OWN:1" }).projection.project(8, 47)).toEqual([
      80, 470,
    ]);
    expect(systems.projections?.("anything")?.worldWidth).toBe(3600);
  });

  it("can be without a list, or not be there", async () => {
    const systems = await MapSystems.open(moduleOf(`export default () => (${TENTHS});`));
    expect(systems.names).toEqual(BUILT_IN);
    expect(systems.projections).toBeDefined();
    expect((await MapSystems.open(undefined)).names).toEqual(BUILT_IN);
  });

  it.each(['"EPSG:5041"', "[5041]", "{}"])("cannot have %s as its list", async (list) => {
    const url = moduleOf(`export const crs = ${list}; export default () => (${TENTHS});`);
    await expect(MapSystems.open(url)).rejects.toThrow(/crs of the projections ".+" is not a list/);
  });
});
