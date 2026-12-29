import { wktOfEpsg } from "@shapefile-ts/parser";
import { describe, expect, it } from "vitest";

import { placementOf } from "../src/internal/placement.ts";

const geographic = (name: string, meridian = 0): string =>
  `GEOGCS["${name}",DATUM["D",SPHEROID["S",6378137,298.257]],PRIMEM["P",${meridian}],UNIT["Degree",0.0174532925199433]]`;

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

  it("is never guessed", () => {
    expect(() => placementOf(wktOfEpsg(32632))).toThrow(/UTM.*32N/i);
    // These degrees do not begin at Greenwich.
    expect(() => placementOf(geographic("GCS_Batavia_Jakarta", 106.8))).toThrow(/Jakarta/);
    expect(() => placementOf('LOCAL_CS["Mine",UNIT["Meter",1]]')).toThrow(/Mine/);
    expect(() => placementOf("no WKT [")).toThrow(/\.prj/);
  });
});
