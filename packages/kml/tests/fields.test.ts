import { describe, expect, it } from "vitest";

import { LoadedFile } from "../src/internal/loaded-file.ts";

const kml = (content: string): string =>
  `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Document>${content}</Document></kml>`;
const place = (content: string): string =>
  `<Placemark><name>p</name>${content}<Point><coordinates>1,2</coordinates></Point></Placemark>`;
const data = (values: Readonly<Record<string, string>>): string =>
  Object.entries(values)
    .map(([name, value]) => `<Data name="${name}"><value>${value}</value></Data>`)
    .join("");
const own = (values: Readonly<Record<string, string>>): string =>
  place(`<ExtendedData>${data(values)}</ExtendedData>`);
const schema = (id: string, fields: Readonly<Record<string, string>>): string =>
  `<Schema name="${id}" id="${id}">${Object.entries(fields)
    .map(([name, type]) => `<SimpleField type="${type}" name="${name}"/>`)
    .join("")}</Schema>`;
const typed = (id: string, values: Readonly<Record<string, string>>): string =>
  place(
    `<ExtendedData><SchemaData schemaUrl="#${id}">${Object.entries(values)
      .map(([name, value]) => `<SimpleData name="${name}">${value}</SimpleData>`)
      .join("")}</SchemaData></ExtendedData>`,
  );
const { signal } = new AbortController();

async function load(content: string, onPiece: (file: LoadedFile) => void = () => {}) {
  const file = new LoadedFile({ name: "file", data: new Blob([kml(content)]) });
  await file.load(() => onPiece(file));
  expect(file.status.type).toBe("loaded");
  const { features } = await file.store.query({ layer: "file", limit: 9999 }, signal);
  const fields = file.store.describe("file")?.fields ?? [];
  return {
    file,
    /** The fields after those that each file has. */
    fields: fields.slice(3).map(({ name, type }) => `${name}: ${type}`),
    first: fields.slice(0, 3).map(({ name }) => name),
    /** Only made when a test asks for them, since a file can have very many. */
    get properties() {
      return features.map(({ properties }) => {
        const { node: _node, name: _name, description: _description, ...others } = properties;
        return others;
      });
    },
  };
}

describe("the fields of a file", () => {
  it("are the node, the name and the description, and one for each value", async () => {
    const { first, fields, properties } = await load(own({ zip: "01234" }) + own({ city: "Rome" }));
    expect(first).toEqual(["node", "name", "description"]);
    // It is not taken for a number, which would lose the zero.
    expect(fields).toEqual(["zip: string", "city: string"]);
    expect(properties).toEqual([
      { zip: "01234", city: null },
      { zip: null, city: "Rome" },
    ]);
  });

  it("can be used in a filter", async () => {
    const { file } = await load(
      schema("s", { floors: "int" }) + typed("s", { floors: "9" }) + typed("s", { floors: "10" }),
    );
    const filter = { op: ">", field: "floors", value: 9 } as const;
    expect(await file.store.count({ layer: "file", filter }, signal)).toBe(1);
  });

  it("have the types of a schema", async () => {
    const types = { a: "int", b: "ushort", c: "double", d: "float", e: "bool", f: "string" };
    const { fields, properties, file } = await load(
      schema("s", types) +
        typed("s", { a: "-7", b: "8", c: "1.5", d: " 2 ", e: "1", f: "3" }) +
        typed("s", { a: "", e: "" }),
    );
    expect(fields).toEqual([
      "a: integer",
      "b: integer",
      "c: number",
      "d: number",
      "e: boolean",
      "f: string",
    ]);
    expect(properties).toEqual([
      { a: -7, b: 8, c: 1.5, d: 2, e: true, f: "3" },
      { a: null, b: null, c: null, d: null, e: null, f: null },
    ]);
    expect(file.status).toMatchObject({ problems: 0 });
  });

  it("count a value that is not of the type as a problem, and are null then", async () => {
    const { properties, file } = await load(
      schema("s", { a: "int", b: "bool", c: "double" }) +
        typed("s", { a: "1.5", b: "maybe", c: "INF" }),
    );
    expect(properties).toEqual([{ a: null, b: null, c: null }]);
    expect(file.status).toMatchObject({ problems: 3 });
  });

  it("have one type for all schemas that are known when they are added", async () => {
    const { fields, properties } = await load(
      schema("s", { a: "int", b: "int" }) +
        schema("t", { a: "double", b: "string" }) +
        typed("s", { a: "1", b: "2" }) +
        typed("t", { a: "1.5", b: "x" }),
    );
    expect(fields).toEqual(["a: number", "b: string"]);
    expect(properties).toEqual([
      { a: 1, b: "2" },
      { a: 1.5, b: "x" },
    ]);
  });

  it("have another name for data that would be taken for something else", async () => {
    const { file, fields, properties } = await load(
      own({ name: "n", description: "d", node: "7", "data.name": "x", "kml.address": "a" }) +
        own({ data: "1", address: "2", open: "3", "data.other": "4", "": "5" }),
    );
    expect(fields).toEqual([
      "data.name: string",
      "data.description: string",
      "data.node: string",
      "data.data.name: string",
      "data.kml.address: string",
      "data: string",
      "address: string",
      "open: string",
      "data.other: string",
      "data.: string",
    ]);
    expect(properties[0]).toMatchObject({
      "data.name": "n",
      "data.description": "d",
      "data.node": "7",
      "data.data.name": "x",
      "data.kml.address": "a",
    });
    expect(properties[1]).toMatchObject({ data: "1", address: "2", open: "3", "data.": "5" });
    const { features } = await file.store.query({ layer: "file", limit: 1 }, signal);
    expect(features[0]?.properties).toMatchObject({ name: "p", description: null });
  });

  it("are not mixed up with what every object has", async () => {
    const { properties } = await load(own({ constructor: "c", ["__proto__"]: "p" }) + own({}));
    expect(properties).toEqual([
      { "data.constructor": "c", "data.__proto__": "p" },
      { "data.constructor": null, "data.__proto__": null },
    ]);
  });

  it("have what else KML says of a placemark, beside data with the same name", async () => {
    const { fields, properties } = await load(
      place(`<address>Main St 1</address><phoneNumber>tel:1</phoneNumber>
        <TimeStamp><when>2025-01</when></TimeStamp>
        <ExtendedData>${data({ address: "other" })}</ExtendedData>`) +
        place("<TimeSpan><begin>2024</begin><end>2025</end></TimeSpan>"),
    );
    expect(fields.toSorted()).toEqual([
      "address: string",
      "kml.address: string",
      "kml.begin: string",
      "kml.end: string",
      "kml.phoneNumber: string",
      "kml.timestamp: string",
    ]);
    expect(properties[0]).toMatchObject({
      address: "other",
      "kml.address": "Main St 1",
      "kml.phoneNumber": "tel:1",
      "kml.timestamp": "2025-01",
    });
    expect(properties[1]).toMatchObject({ "kml.begin": "2024", "kml.end": "2025" });
  });

  it("have the times of a track, and its values, as JSON", async () => {
    const { properties } = await load(
      `${schema("s", {}).replace("</Schema>", '<gx:SimpleArrayField name="heart" type="int"/></Schema>')}
      <Placemark><gx:Track><when>2025-01-01T00:00:00Z</when><when>2025-01-01T00:01:00Z</when>
        <gx:coord>1 2 0</gx:coord><gx:coord>2 3 0</gx:coord>
        <ExtendedData><SchemaData schemaUrl="#s"><gx:SimpleArrayData name="heart">
          <gx:value>90</gx:value><gx:value>91</gx:value></gx:SimpleArrayData></SchemaData></ExtendedData>
      </gx:Track><ExtendedData><SchemaData schemaUrl="#s"><gx:SimpleArrayData name="heart">
          <gx:value>80</gx:value></gx:SimpleArrayData></SchemaData></ExtendedData></Placemark>`,
    );
    expect(properties).toEqual([
      {
        "kml.times": '["2025-01-01T00:00:00Z","2025-01-01T00:01:00Z"]',
        heart: '["80"]',
      },
    ]);
  });

  it("are there as soon as the piece that has them", async () => {
    const seen = new Set<number>();
    // A piece has about 65,000 characters.
    const many = Array.from({ length: 1500 }, () => own({ early: "1" })).join("");
    const { fields, properties } = await load(many + own({ late: "2" }), (file) =>
      seen.add(file.store.describe("file")?.fields.length ?? 0),
    );
    expect([...seen]).toEqual([4, 5]);
    expect(fields).toEqual(["early: string", "late: string"]);
    expect(properties).toHaveLength(1501);
  });

  it("are no more than 1000, so a strange file cannot stop the worker", async () => {
    const many = Array.from({ length: 1100 }, (_, index) => own({ [`f${index}`]: "1" })).join("");
    const { fields, file } = await load(many);
    expect(fields).toHaveLength(1000);
    expect(file.status).toMatchObject({ problems: 100 });
  });
});
