import { describe, expect, it } from "vitest";

import { Archive } from "../src/internal/archive.ts";
import { type Item, itemsOf } from "../src/internal/items.ts";
import { type ArchiveFile, readPieces } from "../src/internal/pieces.ts";
import {
  airspace,
  as52,
  asFaa,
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
  readonly archive = new Archive(itemsOf, DATE);
  readonly files = new Map<string, ArchiveFile>();

  async read(id: string, xml: string): Promise<void> {
    const file: ArchiveFile = { id };
    this.files.set(id, file);
    for await (const { piece, document } of readPieces([xml], { file, pieceLength: 1 })) {
      this.archive.add(piece, document);
    }
    await this.archive.settle(signal);
  }

  async at(date: string): Promise<void> {
    this.archive.at(new Date(date));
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

const valuesOf = async (member: string) => only(await readAll(messageOf(member))).fields;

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

  it("does not lose a change that comes while it looks for a link", async () => {
    const link = edged('<gml:curveMember xlink:href="#shared"/>');
    const reader = await readAll(
      messageOf(
        airspace({ id: 1, designator: "OLD", surface: link }),
        airspace({ id: 2, designator: "OWN", surface: edged(curveOf("shared", square(5))) }),
      ),
    );
    const change = messageOf(renamed(1, "NEW", { type: "Airspace" }));
    const { value: read } = await readPieces([change], { file: { id: "b" } }).next();
    if (read === undefined) throw new Error("no piece");
    reader.archive.show(reader.file("0"), false);
    reader.archive.show(reader.file("0"), true);
    const settled = reader.archive.settle(signal);
    reader.archive.add(read.piece, read.document);
    await settled;
    await reader.archive.settle(signal);
    expect(reader.names).toEqual(["NEW", "OWN"]);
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

  it("reads the message of the FAA, whose features have no UUID", async () => {
    const reader = await readAll(asFaa(messageOf(navaid(1, "A", [1, 2]), navaid(2, "B", [3, 4]))));
    expect(reader.names).toEqual(["A", "B"]);
    expect([...reader.archive.items()].map(({ fields }) => fields.identifier)).toEqual([
      null,
      null,
    ]);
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

describe("the date", () => {
  const begin = "2026-05-01T00:00:00Z";
  const end = "2026-07-01T00:00:00Z";
  const files = [
    messageOf(navaid(1, "OLD", [1, 2]), navaid(2, "B", [3, 4])),
    messageOf(renamed(1, "NEW", { begin, end })),
  ];

  it("chooses the state, and keeps what is the same then", async () => {
    const reader = await readAll(...files);
    expect(reader.names).toEqual(["NEW", "B"]);
    const [, other] = reader.archive.items();
    await reader.at("2026-04-30T23:59:59Z");
    expect(reader.names).toEqual(["OLD", "B"]);
    // It is valid from its begin on, and without its end.
    await reader.at(begin);
    expect(reader.names).toEqual(["NEW", "B"]);
    await reader.at(end);
    expect(reader.names).toEqual(["OLD", "B"]);
    expect([...reader.archive.items()][1]).toBe(other);
    await reader.at("2019-01-01T00:00:00Z");
    expect(reader.names).toEqual([]);
  });

  it("says when something changes next", async () => {
    const reader = await readAll(...files);
    expect(reader.archive.nextChange).toBe(Date.parse(end));
    await reader.at("2026-04-01T00:00:00Z");
    expect(reader.archive.nextChange).toBe(Date.parse(begin));
    await reader.at("2019-01-01T00:00:00Z");
    expect(reader.archive.nextChange).toBe(Date.parse("2020-01-01T00:00:00Z"));
    await reader.at(end);
    expect(reader.archive.nextChange).toBeUndefined();
  });

  it("is in the fields, as when the state begins and ends", async () => {
    const reader = await readAll(...files);
    const valid = () =>
      [...reader.archive.items()].map(({ fields }) => [fields.validFrom, fields.validTo]);
    const start = "2020-01-01T00:00:00.000Z";
    const [from, to] = [new Date(begin).toISOString(), new Date(end).toISOString()];
    expect(valid()).toEqual([
      [from, to],
      [start, null],
    ]);
    await reader.at("2026-04-01T00:00:00Z");
    expect(valid()[0]).toEqual([start, from]);
  });

  it("does not count a change that was cancelled", async () => {
    const change = renamed(1, "NEW", { begin, end }).replace(
      "</aixm:interpretation>",
      "</aixm:interpretation><aixm:sequenceNumber>7</aixm:sequenceNumber>",
    );
    const cancelled = change
      .replace(/<gml:validTime>[^]*<\/gml:validTime>/, '<gml:validTime xsi:nil="true"/>')
      .replace(
        "</aixm:sequenceNumber>",
        "</aixm:sequenceNumber><aixm:correctionNumber>1</aixm:correctionNumber>",
      )
      .replaceAll(/gml:id="x/g, 'gml:id="y');
    const [first = ""] = files;
    const xsi = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';
    const reader = await readAll(
      first,
      messageOf(change),
      messageOf(cancelled).replace(" xmlns:m", ` ${xsi} xmlns:m`),
    );
    expect(reader.names).toEqual(["OLD", "B"]);
    expect(reader.archive.nextChange).toBeUndefined();
  });

  it("does not matter for the file, which is that of the feature and not of its change", async () => {
    const reader = await readAll(...files.toReversed());
    expect([...reader.archive.items()].map(({ fields }) => fields.file)).toEqual(["1", "1"]);
  });
});

describe("the fields", () => {
  it("have the limits as text, and in feet where that is possible", async () => {
    expect(await valuesOf(airspace({ id: 1, designator: "EAD4" }))).toMatchObject({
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

  it("have a label with the designator or the name, and not both", async () => {
    const named = airspace({ id: 1, designator: "EAMN1", type: "TMA" }).replace(
      "<aixm:designator>",
      "<aixm:name>MAGNETO</aixm:name><aixm:designator>",
    );
    const { label, designator, name } = await valuesOf(named);
    expect([label, designator, name]).toEqual([
      "Terminal control area MAGNETO, GND to 5000 ft MSL",
      "EAMN1",
      "MAGNETO",
    ]);
  });

  it("have all others as JSON", async () => {
    const { properties, lower, upperFeet } = await valuesOf(waypoint(1, "ABC", [1, 2]));
    expect(JSON.parse(String(properties))).toMatchObject({ designator: "ABC" });
    expect([lower, upperFeet]).toEqual([null, null]);
  });
});
