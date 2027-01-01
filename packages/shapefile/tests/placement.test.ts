import { wktOfEpsg } from "@shapefile-ts/parser";
import { Proj4Projection } from "@mapez/mapi-proj4";
import type { Projections } from "@map-worker/toolkit";
import { describe, expect, it } from "vitest";

import { placementOf } from "../src/internal/placement.ts";
import { projected, sinusoidal } from "./projections.ts";

const geographic = (name: string, meridian = 0): string =>
  `GEOGCS["${name}",DATUM["D",SPHEROID["S",6378137,298.257]],PRIMEM["P",${meridian}],UNIT["Degree",0.0174532925199433]]`;

const fails = (): never => {
  throw new Error("no such projection");
};

const mapez: Projections = (definition) => new Proj4Projection(definition);

describe("where the positions of a file are", () => {
  it("is as they are for degrees, and for a file that does not say it", () => {
    expect(placementOf(undefined)).toEqual({});
    for (const epsg of [4326, 4269, 4258]) {
      expect(placementOf(wktOfEpsg(epsg))).toEqual({});
    }
    expect(placementOf(geographic("GCS_WGS_1984"))).toEqual({});
  });

  it("is converted from web mercator", () => {
    const { project, warning } = placementOf(wktOfEpsg(3857));
    expect(warning).toBeUndefined();
    const [x = 0, y = 0] = project?.(20037508.342789244, 20037508.342789244) ?? [];
    expect(x).toBeCloseTo(180, 9);
    expect(y).toBeCloseTo(85.0511287798, 9);
  });

  it("comes with a warning for degrees of another datum", () => {
    expect(placementOf(geographic("GCS_North_American_1927"))).toEqual({
      warning: expect.stringMatching(/GCS_North_American_1927.*100 meters/),
    });
  });

  it("comes from the application for all others", () => {
    const asked: string[] = [];
    const projections: Projections = (prj) => {
      asked.push(prj);
      return prj.includes("Unknown") ? undefined : sinusoidal;
    };
    const prj = projected("Sinusoidal");
    const { project, isConverted } = placementOf(prj, projections);
    expect(project?.(50, 60)[0]).toBeCloseTo(100, 9);
    expect(isConverted).toBe(true);
    expect(placementOf(geographic("GCS_Batavia_Jakarta", 106.8), projections)).toHaveProperty(
      "project",
    );
    // Also those that would only have a warning.
    const old = placementOf(geographic("GCS_North_American_1927"), projections);
    expect(old).toHaveProperty("project");
    expect(old).not.toHaveProperty("warning");
    expect(asked[0]).toBe(prj);
    expect(asked).toHaveLength(3);
    // What the plugin knows is not asked for.
    expect(placementOf(wktOfEpsg(4326), projections)).toEqual({});
    expect(placementOf(wktOfEpsg(3857), projections)).not.toHaveProperty("isConverted");
    expect(placementOf(undefined, projections)).toEqual({});
    expect(asked).toHaveLength(3);
    // Without an answer, it is as without the function.
    expect(() => placementOf(projected("Unknown"), projections)).toThrow(/Unknown.*projections/);
    expect(placementOf(geographic("Unknown"), projections)).toHaveProperty("warning");
  });

  it("is also there beyond the edge that a map in the same system has", () => {
    // Shapes are not drawn as far north on a map of the south pole, but a file has the numbers.
    const system = new Proj4Projection("EPSG:3031");
    expect(system.edge).toMatchObject({ type: "circle", radius: 159 });
    const { x, y } = system.project({ lat: 75, lng: 20 });
    const { project, within } = placementOf(projected("Antarctic"), () => system);
    const [longitude = 0, latitude = 0] = project?.(x, y) ?? [];
    expect(longitude).toBeCloseTo(20, 6);
    expect(latitude).toBeCloseTo(75, 6);
    const [, , , north = 0] = within?.([x - 1000, y - 1000, x + 1000, y + 1000]).bbox ?? [];
    expect(north).toBeGreaterThan(74.9);
  });

  it("comes from MapEZ for all that proj4js knows", () => {
    const utm = placementOf(wktOfEpsg(32632), mapez);
    const [x = 0, y = 0] = utm.project?.(500_000, 5_000_000) ?? [];
    // On the meridian in the middle of the zone, 5,000 kilometers from the equator.
    expect(x).toBeCloseTo(9, 9);
    expect(y).toBeCloseTo(45.153, 3);
    expect(utm.isConverted).toBe(true);
    expect(() => placementOf(projected("Nonsense"), mapez)).toThrow(/Nonsense/);
  });

  it("is not known when the function of the application fails", () => {
    expect(() => placementOf(projected("Bonne"), fails)).toThrow(/Bonne.*no such projection/);
    // As a function in plain JavaScript can be.
    const wrong = (() => ({ project: 1 })) as unknown as Projections;
    expect(() => placementOf(projected("Bonne"), wrong)).toThrow(/Bonne.*project and unproject/);
  });

  it("is never guessed", () => {
    expect(() => placementOf(wktOfEpsg(32632))).toThrow(/UTM.*32N/i);
    // These degrees do not begin at Greenwich.
    expect(() => placementOf(geographic("GCS_Batavia_Jakarta", 106.8))).toThrow(/Jakarta/);
    expect(() => placementOf('LOCAL_CS["Mine",UNIT["Meter",1]]')).toThrow(/Mine/);
    expect(() => placementOf("no WKT [")).toThrow(/\.prj/);
  });
});
