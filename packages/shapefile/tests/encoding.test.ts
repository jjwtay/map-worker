import { Web } from "@map-worker/toolkit/loading";
import { writeShapefile } from "@shapefile-ts/parser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Budget } from "../src/internal/budget.ts";
import { LoadedFile } from "../src/internal/loaded-file.ts";
import { serveRanges } from "./range-server.ts";

const { signal } = new AbortController();
afterEach(() => vi.unstubAllGlobals());

const NAMES = ["Москва", "Казань", "Новосибирск", "Самара", "Екатеринбург", "Воронеж"];
const WIDTH = 40;

/** Text in Windows-1251: the letters are in the order of Unicode there. */
const bytesOf = (text: string): readonly number[] =>
  Array.from(text, (letter) => {
    const code = letter.codePointAt(0) ?? 0;
    return code >= 0x410 ? code - 0x410 + 0xc0 : code;
  });

/** Points with names in Windows-1251, and nothing that says so. */
function cities(count: number) {
  const { files } = writeShapefile(
    {
      records: Array.from({ length: count }, (_, i) => ({
        shape: { type: "point" as const, x: (i % 300) - 150, y: (i % 150) - 75 },
        attributes: { A: "x" },
      })),
    },
    { qix: true },
  );
  const header = 65;
  const dbf = new Uint8Array(header + count * (WIDTH + 1) + 1).fill(0x20);
  const view = new DataView(dbf.buffer);
  dbf.fill(0, 0, header);
  dbf.set([3, 126, 12, 30]);
  view.setUint32(4, count, true);
  view.setUint16(8, header, true);
  view.setUint16(10, WIDTH + 1, true);
  dbf.set(bytesOf("ГОРОД"), 32);
  dbf[32 + 11] = "C".charCodeAt(0);
  dbf[32 + 16] = WIDTH;
  dbf[64] = 0x0d;
  for (let i = 0; i < count; i += 1) {
    dbf.set(bytesOf(NAMES[i % NAMES.length] ?? ""), header + i * (WIDTH + 1) + 1);
  }
  dbf[dbf.length - 1] = 0x1a;
  const { shp = dbf, shx = dbf, qix = dbf } = files;
  return { shp, shx, qix, dbf };
}

/** Opens a file with a rule for a city, whose field has a name in Russian too. */
async function open(count: number) {
  const files = cities(count);
  const asked = serveRanges(
    Object.fromEntries(
      Object.entries(files).map(([e, bytes]) => [`a.${e}`, { bytes: bytes.slice() }]),
    ),
  );
  const shared = { web: new Web(), budget: new Budget(1e8), maxBytes: 1e8 };
  const rules = [
    { filter: { op: "=", field: "ГОРОД", value: "Казань" }, style: { fill: "red" } },
  ] as const;
  const file = new LoadedFile({ data: "https://a.example/a.shp" }, { rules }, shared, () => {});
  file.start();
  await vi.waitFor(() => expect(file.status.type).not.toMatch(/waiting|loading/), { interval: 5 });
  const ofTable = () => asked.filter(({ url }) => url.endsWith(".dbf"));
  return { file, ofTable };
}

describe("a shapefile in Russian that does not say its encoding", () => {
  it.each([
    ["whole", 600],
    ["in parts", 60_000],
  ])("is read %s", async (_, count) => {
    const { file, ofTable } = await open(count);
    expect(file.status).toMatchObject({ type: "loaded", problems: 0, warnings: [] });
    expect(file.description).toMatchObject({ fields: [{ name: "ГОРОД", type: "string" }] });
    // The first rows, which say what the encoding is, come with the fields.
    expect(ofTable()).toHaveLength(1);
    expect(await file.attributes(1, signal)).toEqual({ ГОРОД: "Москва" });
    const page = await file.withRecords(
      async (records) =>
        records.query(
          { layer: "a", filter: { op: "=", field: "ГОРОД", value: "Самара" }, limit: 2 },
          signal,
        ),
      signal,
    );
    expect(page.features.map(({ id, properties }) => [id, properties])).toEqual([
      ["4", { ГОРОД: "Самара" }],
      ["10", { ГОРОД: "Самара" }],
    ]);
  });
});
