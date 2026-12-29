/**
 * Writes the shapes of all zones of the National Weather Service, for alerts that only have codes.
 *
 *     node packages/cap-alerts/examples/map/zones/make-zones.ts <folder with the zips> <file to write>
 *
 * The zips are those of https://www.weather.gov/gis/ with the public forecast zones (z_), the coastal
 * (mz) and offshore (oz) marine zones, the counties (c_) and the fire weather zones (fz).
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { type PolygonShape, polygonsOf, readShapefiles } from "@shapefile-ts/parser";
import { fflateAdapter } from "@shapefile-ts/zip-adapter-fflate";

import { type Position, type Ring, simplifier } from "./simplify.ts";

/** In degrees, about half a kilometer. */
const ERROR = 0.005;
const DIGITS = 3;

type Attributes = Readonly<Record<string, unknown>>;
const text = (attributes: Attributes, name: string): string => String(attributes[name] ?? "");
const zone = (attributes: Attributes): string =>
  `${text(attributes, "STATE")}Z${text(attributes, "ZONE")}`;

/**
 * The files by how their names begin, and their codes. The first one that has a code wins. Nearly all
 * fire weather zones with the code of a forecast zone are the same, so only the others are of use.
 */
const FILES: readonly (readonly [start: string, codeOf: (attributes: Attributes) => string])[] = [
  ["z_", zone],
  ["mz", (attributes) => text(attributes, "ID")],
  ["oz", (attributes) => text(attributes, "ID")],
  ["c_", (attributes) => `${text(attributes, "STATE")}C${text(attributes, "FIPS").slice(-3)}`],
  ["fz", zone],
];

/** The polygons of a shape, each with its outer ring first. */
function polygons(shape: PolygonShape): readonly (readonly Ring[])[] {
  const { parts, positions } = shape;
  const ringAt = (part: number): Ring => {
    const [from = 0, to = positions.length / 2] = [parts[part], parts[part + 1]];
    return Array.from({ length: to - from }, (_, index): Position => [
      positions[2 * (from + index)] ?? 0,
      positions[2 * (from + index) + 1] ?? 0,
    ]);
  };
  return polygonsOf(shape).map((rings) => rings.map(ringAt));
}

/** With fewer digits, and without the positions that are then the same as the one before. */
function rounded(ring: Ring, digits = DIGITS): Ring {
  const short = ring.map(([x, y]): Position => [
    Number(x.toFixed(digits)),
    Number(y.toFixed(digits)),
  ]);
  return short.filter(
    ([x, y], index) => index === 0 || x !== short[index - 1]?.[0] || y !== short[index - 1]?.[1],
  );
}

const areaOf = (ring: Ring): number =>
  Math.abs(
    ring.reduce((sum, [x, y], index) => {
      const [nextX, nextY] = ring[index + 1] ?? [x, y];
      return sum + (x * nextY - nextX * y) / 2;
    }, 0),
  );

/** Less than this is not seen on a map of a country, in square degrees. */
const LEAST = ERROR * ERROR * 4;

/** A smaller ring, or for an island that would then be a line or a dot, all of it. */
function smaller(ring: Ring, simplify: (ring: Ring) => Ring): Ring {
  const short = rounded(simplify(ring));
  return short.length > 3 ? short : rounded(ring, DIGITS + 2);
}

/** What is large enough, or else the largest one, so that no zone is lost. */
function visible(all: readonly (readonly Ring[])[]): readonly (readonly Ring[])[] {
  const sized = all
    .map(([outer = [], ...holes]) => ({ outer, holes, area: areaOf(outer) }))
    .toSorted((a, b) => b.area - a.area);
  return sized
    .filter(({ area, outer }, index) => index === 0 || (area > LEAST && outer.length > 3))
    .map(({ outer, holes }) => [
      outer,
      ...holes.filter((hole) => hole.length > 3 && areaOf(hole) > LEAST),
    ]);
}

const [folder, target] = process.argv.slice(2);
if (folder === undefined || target === undefined) {
  throw new Error("It needs the folder with the zips, and the file to write");
}

const features = new Map<string, readonly (readonly Ring[])[]>();
for (const [start, codeOf] of FILES) {
  const file = readdirSync(folder).find((name) => name.startsWith(start) && name.endsWith(".zip"));
  if (file === undefined) {
    throw new Error(`There is no ${start}*.zip in ${folder}`);
  }
  const [shapefile] = await readShapefiles(readFileSync(path.join(folder, file)), {
    zip: fflateAdapter,
  });
  const found = new Map<string, (readonly Ring[])[]>();
  for (const { shape, attributes } of shapefile?.records ?? []) {
    if (shape?.type === "polygon") {
      const code = codeOf(attributes);
      found.set(code, [...(found.get(code) ?? []), ...polygons(shape)]);
    }
  }
  const simplify = simplifier([...found.values()].flat(2), ERROR);
  let added = 0;
  for (const [code, own] of found) {
    if (!features.has(code)) {
      added += 1;
      features.set(code, visible(own.map((rings) => rings.map((ring) => smaller(ring, simplify)))));
    }
  }
  console.log(`${file}: ${found.size} codes, ${added} of them new`);
}

const collection = {
  type: "FeatureCollection",
  features: [...features]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, coordinates]) => ({
      type: "Feature",
      id,
      properties: null,
      geometry:
        coordinates.length === 1
          ? { type: "Polygon", coordinates: coordinates[0] }
          : { type: "MultiPolygon", coordinates },
    })),
};
writeFileSync(target, JSON.stringify(collection));
console.log(`${features.size} zones`);
