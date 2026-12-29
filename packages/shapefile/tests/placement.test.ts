import { wktOfEpsg } from "@shapefile-ts/parser";
import { describe, expect, it } from "vitest";

import { placementOf } from "../src/internal/placement.ts";
import { projected, sinusoidal } from "./projections.ts";

const geographic = (name: string, meridian = 0): string =>
  `GEOGCS["${name}",DATUM["D",SPHEROID["S",6378137,298.257]],PRIMEM["P",${meridian}],UNIT["Degree",0.0174532925199433]]`;

const fails = (): never => {
  throw new Error("no such projection");
};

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
    const projector = (prj: string) => {
      asked.push(prj);
      return prj.includes("Unknown") ? undefined : sinusoidal;
    };
    const prj = projected("Sinusoidal");
    const { project, isConverted } = placementOf(prj, projector);
    expect(project?.(50, 60)[0]).toBeCloseTo(100, 9);
    expect(isConverted).toBe(true);
    expect(placementOf(geographic("GCS_Batavia_Jakarta", 106.8), projector)).toHaveProperty(
      "project",
    );
    // Also those that would only have a warning.
    const old = placementOf(geographic("GCS_North_American_1927"), projector);
    expect(old).toHaveProperty("project");
    expect(old).not.toHaveProperty("warning");
    expect(asked[0]).toBe(prj);
    expect(asked).toHaveLength(3);
    // What the plugin knows is not asked for.
    expect(placementOf(wktOfEpsg(4326), projector)).toEqual({});
    expect(placementOf(wktOfEpsg(3857), projector)).not.toHaveProperty("isConverted");
    expect(placementOf(undefined, projector)).toEqual({});
    expect(asked).toHaveLength(3);
    // Without an answer, it is as without the function.
    expect(() => placementOf(projected("Unknown"), projector)).toThrow(/Unknown.*projector/);
    expect(placementOf(geographic("Unknown"), projector)).toHaveProperty("warning");
  });

  it("is not known when the function of the application fails", () => {
    expect(() => placementOf(projected("Bonne"), fails)).toThrow(/Bonne.*no such projection/);
    // As a function in plain JavaScript can be.
    const wrong = (() => ({ forward: 1 })) as unknown as () => typeof sinusoidal;
    expect(() => placementOf(projected("Bonne"), wrong)).toThrow(/Bonne.*forward/);
  });

  it("is never guessed", () => {
    expect(() => placementOf(wktOfEpsg(32632))).toThrow(/UTM.*32N/i);
    // These degrees do not begin at Greenwich.
    expect(() => placementOf(geographic("GCS_Batavia_Jakarta", 106.8))).toThrow(/Jakarta/);
    expect(() => placementOf('LOCAL_CS["Mine",UNIT["Meter",1]]')).toThrow(/Mine/);
    expect(() => placementOf("no WKT [")).toThrow(/\.prj/);
  });
});
