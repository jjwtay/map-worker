import { describe, expect, it } from "vitest";

import { affectedBy } from "../src/internal/affected.ts";
import { Archive } from "../src/internal/archive.ts";
import { itemsOf } from "../src/internal/items.ts";
import { readPieces } from "../src/internal/pieces.ts";
import { element, linkTo, messageOf, placeless, renamed } from "./aixm-xml.ts";

const runway = [
  placeless("Runway", 1, "09/27"),
  placeless("RunwayDirection", 2, "09", linkTo("usedRunway", 1)),
  placeless("RunwayDirection", 3, "27", linkTo("usedRunway", 1)),
  element("RunwayElement", 4, linkTo("associatedRunway", 1), 1),
  element("RunwayElement", 5, linkTo("associatedRunway", 1), 2),
  element("RunwayElement", 6, linkTo("associatedRunway", 9), 2),
];

const numberOf = (key: string): number => Number(key.slice(-12));

/** Which features are affected by which, with the numbers of their UUIDs. */
async function affectedIn(...members: readonly string[]) {
  const archive = new Archive(itemsOf, new Date("2026-06-01T00:00:00Z"));
  for await (const { piece, document } of readPieces([messageOf(...members)], {
    file: { id: "a" },
  })) {
    archive.add(piece, document);
  }
  await archive.settle(new AbortController().signal);
  const items = [...archive.items()];
  const find = affectedBy(items);
  return Object.fromEntries(
    items.flatMap((item) => {
      const by = find(item).map(numberOf);
      return by.length === 0 ? [] : [[numberOf(item.key), by]];
    }),
  );
}

describe("what is affected by the change of another feature", () => {
  it("is nothing without a change", async () => {
    expect(await affectedIn(...runway)).toEqual({});
  });

  it("is the surface of a runway, when one of its directions or the runway has changed", async () => {
    const [direction, other, whole] = [2, 3, 1].map((id) =>
      renamed(id, "X", { type: id === 1 ? "Runway" : "RunwayDirection" }),
    );
    expect(await affectedIn(...runway, direction ?? "")).toEqual({ 4: [2], 5: [2] });
    expect(await affectedIn(...runway, direction ?? "", other ?? "")).toEqual({
      4: [2, 3],
      5: [2, 3],
    });
    expect(await affectedIn(...runway, whole ?? "")).toEqual({ 4: [1], 5: [1] });
  });

  it("is not another part of the same runway", async () => {
    const change = renamed(4, "", { type: "RunwayElement" }).replace(
      "<aixm:designator></aixm:designator>",
      "<aixm:type>NORMAL</aixm:type>",
    );
    expect(await affectedIn(...runway, change)).toEqual({});
  });

  it.each([
    ["Apron", "ApronElement", "associatedApron"],
    ["Taxiway", "TaxiwayElement", "associatedTaxiway"],
  ])("is the surface of an %s", async (type, part, link) => {
    // An apron has a name, and a taxiway a designator.
    const property = type === "Apron" ? "aixm:name" : "aixm:designator";
    const members = [
      placeless(type, 1, "A").replaceAll("aixm:designator", property),
      element(part, 2, linkTo(link, 1), 1),
    ];
    const change = renamed(1, "B", { type }).replaceAll("aixm:designator", property);
    expect(await affectedIn(...members, change)).toEqual({ 2: [1] });
  });
});
