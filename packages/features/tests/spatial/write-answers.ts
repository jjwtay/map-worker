/**
 * Asks PostGIS what is true of the shapes in `shapes.ts`, and writes it into `answers.json`. It needs
 * Docker, and only has to run when the shapes have changed:
 *
 *     node packages/features/tests/spatial/write-answers.ts
 *     npm run format
 */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

import type { FeatureGeometry } from "@map-worker/core/plugin";

import { GRID, PLACES, SHAPES } from "./shapes.ts";

const IMAGE = "postgis/postgis:17-3.5-alpine";

const docker = (args: readonly string[], input = ""): string =>
  execFileSync("docker", args, { input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });

/** The shapes as rows of a table, in their order. */
const rowsOf = (shapes: Readonly<Record<string, FeatureGeometry>>): string =>
  Object.values(shapes)
    .map((shape, index) => `(${index}, ST_GeomFromGeoJSON('${JSON.stringify(shape)}'))`)
    .join(",\n");

/** A list for each shape, with something about it and each of the others. */
const table = (shapes: Readonly<Record<string, FeatureGeometry>>, what: string): string =>
  `WITH shapes (id, shape) AS (VALUES ${rowsOf(shapes)}),
  lists AS (
    SELECT a.id, json_agg(${what} ORDER BY b.id) AS list
    FROM shapes a CROSS JOIN shapes b GROUP BY a.id
  )
  SELECT json_agg(list ORDER BY id) FROM lists;`;

/** Shorter than a table. */
const texts = (what: string): string =>
  `WITH shapes (id, shape) AS (VALUES ${rowsOf(GRID)}),
  texts AS (
    SELECT a.id, string_agg((${what})::int::text, '' ORDER BY b.id) AS text
    FROM shapes a CROSS JOIN shapes b GROUP BY a.id
  )
  SELECT json_agg(text ORDER BY id) FROM texts;`;

const container = docker(["run", "--rm", "-d", "-e", "POSTGRES_PASSWORD=x", IMAGE]).trim();
try {
  const ask = (sql: string): unknown =>
    JSON.parse(
      docker(["exec", "-i", container, "psql", "-U", "postgres", "-h", "127.0.0.1", "-qtA"], sql),
    );
  for (let count = 0; ; count += 1) {
    try {
      ask("SELECT to_json(PostGIS_Version());");
      break;
    } catch (error) {
      if (count === 60) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  const invalid = ask(
    `WITH shapes (id, shape) AS (VALUES ${rowsOf({ ...SHAPES, ...GRID })})
    SELECT coalesce(json_agg(id), '[]') FROM shapes WHERE NOT ST_IsValid(shape);`,
  );
  if (JSON.stringify(invalid) !== "[]") {
    throw new Error(`These shapes are not valid: ${JSON.stringify(invalid)}`);
  }
  const answers = {
    names: Object.keys(SHAPES),
    intersects: ask(table(SHAPES, "ST_Intersects(a.shape, b.shape)::int")),
    within: ask(table(SHAPES, "ST_Within(a.shape, b.shape)::int")),
    /** A text for each shape, with a digit for each of the others. */
    grid: {
      intersects: ask(texts("ST_Intersects(a.shape, b.shape)")),
      within: ask(texts("ST_Within(a.shape, b.shape)")),
    },
    places: Object.keys(PLACES),
    /** In meters, on a sphere. */
    distances: ask(
      table(
        PLACES,
        "round(ST_Distance(a.shape::geography, b.shape::geography, false)::numeric, 3)",
      ),
    ),
  };
  writeFileSync(new URL("answers.json", import.meta.url), `${JSON.stringify(answers)}\n`);
} finally {
  docker(["rm", "-f", container]);
}
