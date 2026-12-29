import { describe, expect, it } from "vitest";

import { Archive, type ArchiveFile } from "../src/internal/archive.ts";
import { type Item, itemsOf } from "../src/internal/items.ts";
import { readPieces } from "../src/internal/pieces.ts";
import {
  airspace,
  as52,
  curveOf,
  edged,
  memberOf,
  messageOf,
  navaid,
  point,
  renamed,
  ring,
  square,
  uuidOf,
  waypoint,
} from "./aixm-xml.ts";

const DATE = new Date("2026-06-01T00:00:00Z");
const { signal } = new AbortController();

/** Reads files one after the other, with a piece for each member. */
class Reader {
  readonly archive = new Archive((joined) => itemsOf(joined, DATE));
  readonly files = new Map<string, ArchiveFile>();

  async read(id: string, xml: string): Promise<void> {
    const file: ArchiveFile = { id };
    this.files.set(id, file);
    for await (const { piece, document } of readPieces([xml], { file, pieceLength: 1 })) {
      this.archive.add(piece, document);
    }
    await this.archive.settle(signal);
  }

  /** The designators, as in the fields. */
  get names(): readonly unknown[] {
    return [...this.archive.items()].map(({ fields }) => fields.designator);
  }

  file(id: string): ArchiveFile {
    const file = this.files.get(id);
    if (file === undefined) throw new Error(`no file ${id}`);
    return file;
  }
}

async function readAll(...files: readonly string[]): Promise<Reader> {
  const reader = new Reader();
  for (const [index, xml] of files.entries()) {
    await reader.read(`${index}`, xml);
  }
  return reader;
}

const only = (reader: Reader): Item => {
  const [item, ...others] = reader.archive.items();
  if (item === undefined || others.length > 0) throw new Error("not one item");
  return item;
};

const fieldsOf = async (member: string) => only(await readAll(messageOf(member))).fields;

describe("the archive", () => {
  it("has the state of a feature whose change is in another piece", async () => {
    const both = [navaid(1, "OLD", [1, 2]), renamed(1, "NEW")] as const;
    for (const members of [both, both.toReversed()]) {
      const reader = await readAll(messageOf(...members));
      const { fields, geometry } = only(reader);
      expect(fields).toMatchObject({ designator: "NEW", isChanged: true, changes: "designator" });
      expect(geometry).toEqual({ type: "Point", coordinates: [1, 2] });
    }
  });

  it("has it when the change is in another file, also when that comes first", async () => {
    const files = [messageOf(navaid(1, "OLD", [1, 2])), messageOf(renamed(1, "NEW"))];
    expect((await readAll(...files)).names).toEqual(["NEW"]);
    expect((await readAll(...files.toReversed())).names).toEqual(["NEW"]);
  });

  it("changes back when the file of the change is hidden or removed", async () => {
    const reader = await readAll(messageOf(navaid(1, "OLD", [1, 2])), messageOf(renamed(1, "NEW")));
    reader.archive.show(reader.file("1"), false);
    await reader.archive.settle(signal);
    expect(reader.names).toEqual(["OLD"]);
    reader.archive.show(reader.file("1"), true);
    await reader.archive.settle(signal);
    expect(reader.names).toEqual(["NEW"]);
    reader.archive.remove(reader.file("1"));
    await reader.archive.settle(signal);
    expect(reader.names).toEqual(["OLD"]);
    reader.archive.remove(reader.file("0"));
    await reader.archive.settle(signal);
    expect(reader.names).toEqual([]);
  });

  it("keeps the items that nothing changed", async () => {
    const reader = await readAll(messageOf(navaid(1, "A", [1, 2]), navaid(2, "B", [3, 4])));
    const before = [...reader.archive.items()];
    await reader.read("notam", messageOf(renamed(2, "C")));
    const after = [...reader.archive.items()];
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
  });

  it("leaves out a change without what it changes", async () => {
    expect((await readAll(messageOf(renamed(1, "NEW")))).names).toEqual([]);
  });

  it("follows a link to a geometry in another piece", async () => {
    const reader = await readAll(
      messageOf(
        airspace({
          id: 1,
          designator: "LINK",
          surface: edged('<gml:curveMember xlink:href="#shared"/>'),
        }),
        navaid(9, "BETWEEN", [0, 0]),
        airspace({ id: 2, designator: "OWN", surface: edged(curveOf("shared", square(5))) }),
      ),
    );
    const linked = [...reader.archive.items()].find(({ fields }) => fields.designator === "LINK");
    expect(linked?.geometry?.type).toBe("Polygon");
  });

  it("reads AIXM 5.2, beside 5.1.1", async () => {
    const reader = await readAll(
      as52(messageOf(navaid(1, "A", [1, 2]))),
      messageOf(navaid(2, "B", [3, 4])),
    );
    expect(reader.names).toEqual(["A", "B"]);
  });

  it("has one item for each geometry, and one for a feature without any", async () => {
    const reader = await readAll(
      messageOf(
        memberOf({
          type: "AirportHeliport",
          id: 1,
          slices: [
            {
              content: `<aixm:designator>EADD</aixm:designator><aixm:ARP>${point([1, 2])}</aixm:ARP>
                <aixm:aviationBoundary>${ring(square(1)).replaceAll("aixm:Surface", "aixm:ElevatedSurface")}</aixm:aviationBoundary>`,
            },
          ],
        }),
        memberOf({
          type: "Runway",
          id: 2,
          slices: [{ content: "<aixm:designator>09/27</aixm:designator>" }],
        }),
      ),
    );
    const items = [...reader.archive.items()];
    expect(items.map(({ id, geometry }) => [id, geometry?.type])).toEqual([
      [uuidOf(1), "Point"],
      [`${uuidOf(1)}.1`, "Polygon"],
      [uuidOf(2), undefined],
    ]);
  });
});

describe("the fields", () => {
  it("have the limits as text, and in feet where that is possible", async () => {
    expect(await fieldsOf(airspace({ id: 1, designator: "EAD4" }))).toMatchObject({
      file: "0",
      identifier: uuidOf(1),
      type: "Airspace",
      kind: "D",
      designator: "EAD4",
      label: "Danger area EAD4, GND to 5000 ft MSL",
      lower: "GND",
      upper: "5000 FT MSL",
      lowerFeet: 0,
      upperFeet: 5000,
      isChanged: false,
      changes: null,
    });
  });

  it("have all others as JSON", async () => {
    const { properties, lower, upperFeet } = await fieldsOf(waypoint(1, "ABC", [1, 2]));
    expect(JSON.parse(String(properties))).toMatchObject({ designator: "ABC" });
    expect([lower, upperFeet]).toEqual([null, null]);
  });
});
