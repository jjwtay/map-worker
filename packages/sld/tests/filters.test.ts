import { propertyTest } from "@map-worker/features/store";
import { stylesOf } from "@map-worker/sld";
import { describe, expect, it } from "vitest";

import { area, fill, filter, is, rule, sld } from "./sld-xml.ts";

const fields = [
  { name: "people", type: "integer" },
  { name: "name", type: "string" },
] as const;

/** Reads a style with one filter. */
const read = (condition: string) =>
  stylesOf(sld(rule("One", filter(condition), area(fill("#ff0000")))));

/** Whether a feature fits a condition. */
function fits(condition: string, people: number | null, name: string | null = null): boolean {
  const { styles, reports } = read(condition);
  expect(reports).toEqual([]);
  const translated = styles[0]?.rules?.[0]?.filter;
  if (translated === undefined) throw new Error("no filter");
  return propertyTest(translated, fields)({ people, name });
}
const not = (condition: string) => `<ogc:Not>${condition}</ogc:Not>`;
const like = (pattern: string, more = "") =>
  `<ogc:PropertyIsLike wildCard="*" singleChar="?" escape="!"${more}><ogc:PropertyName>name</ogc:PropertyName><ogc:Literal>${pattern}</ogc:Literal></ogc:PropertyIsLike>`;

describe("a filter", () => {
  it.each([
    ["EqualTo", [false, true, false]],
    ["NotEqualTo", [true, false, true]],
    ["LessThan", [true, false, false]],
    ["LessThanOrEqualTo", [true, true, false]],
    ["GreaterThan", [false, false, true]],
    ["GreaterThanOrEqualTo", [false, true, true]],
  ] as const)("compares with %s, also as numbers", (operator, expected) => {
    expect([9, 10, 11].map((people) => fits(is(operator, "people", 10), people))).toEqual(expected);
  });

  it("can have the value first, and a prefix before the name", () => {
    const flipped = `<ogc:PropertyIsLessThan><ogc:Literal>10</ogc:Literal><ogc:PropertyName>topp:people</ogc:PropertyName></ogc:PropertyIsLessThan>`;
    expect([9, 10, 11].map((people) => fits(flipped, people))).toEqual([false, false, true]);
  });

  it("combines conditions", () => {
    const [few, bern] = [is("LessThan", "people", 5), is("EqualTo", "name", "Bern")];
    expect(fits(`<ogc:And>${few}${bern}</ogc:And>`, 1, "Bern")).toBe(true);
    expect(fits(`<ogc:And>${few}${bern}</ogc:And>`, 9, "Bern")).toBe(false);
    expect(fits(`<ogc:Or>${few}${bern}</ogc:Or>`, 9, "Bern")).toBe(true);
    const between = `<ogc:PropertyIsBetween><ogc:PropertyName>people</ogc:PropertyName><ogc:LowerBoundary><ogc:Literal>2</ogc:Literal></ogc:LowerBoundary><ogc:UpperBoundary><ogc:Literal>4</ogc:Literal></ogc:UpperBoundary></ogc:PropertyIsBetween>`;
    expect([1, 2, 4, 5].map((people) => fits(between, people))).toEqual([false, true, true, false]);
  });

  it("knows what has no value, which differs from any other", () => {
    const empty = `<ogc:PropertyIsNull><ogc:PropertyName>people</ogc:PropertyName></ogc:PropertyIsNull>`;
    expect(fits(empty, null)).toBe(true);
    expect(fits(empty, 1)).toBe(false);
    expect(fits(is("NotEqualTo", "people", 1), null)).toBe(true);
    // It does not fit the condition, so it fits the opposite.
    expect(fits(not(is("LessThan", "people", 5)), null)).toBe(true);
    expect(fits(not(not(is("LessThan", "people", 5))), null)).toBe(false);
    expect(fits(not(like("B*")), 1, null)).toBe(true);
  });

  it("finds text with signs for any other", () => {
    expect(fits(like("B?r*"), 1, "Bern")).toBe(true);
    expect(fits(like("B?r"), 1, "Bern")).toBe(false);
    expect(fits(like("B!*"), 1, "B*")).toBe(true);
    expect(fits(like("B!*"), 1, "Bern")).toBe(false);
  });

  it.each([
    [
      "a place",
      `<ogc:BBOX><ogc:PropertyName>geom</ogc:PropertyName><gml:Box xmlns:gml="http://www.opengis.net/gml"/></ogc:BBOX>`,
      "BBOX",
    ],
    [
      "a function",
      `<ogc:PropertyIsEqualTo><ogc:Function name="strLength"><ogc:PropertyName>name</ogc:PropertyName></ogc:Function><ogc:Literal>4</ogc:Literal></ogc:PropertyIsEqualTo>`,
      "strLength",
    ],
    [
      "two fields",
      `<ogc:PropertyIsEqualTo><ogc:PropertyName>a</ogc:PropertyName><ogc:PropertyName>b</ogc:PropertyName></ogc:PropertyIsEqualTo>`,
      "a field with a value",
    ],
    ["ids", `<ogc:FeatureId fid="countries.1"/>`, "ids"],
    ["a sign that has another meaning here", like("50%"), "%"],
    [
      "one that cannot be translated, among others",
      `<ogc:Or>${is("EqualTo", "people", 1)}<ogc:BBOX><ogc:PropertyName>geom</ogc:PropertyName></ogc:BBOX></ogc:Or>`,
      "BBOX",
    ],
  ])("with %s leaves out the whole rule, and says so", (_, condition, cause) => {
    const { styles, reports } = read(condition);
    expect(styles).toEqual([]);
    expect(reports[0]).toMatch(/^Style "test", rule 1 \("One"\): it is left out, since its filter/);
    expect(reports[0]).toContain(cause);
  });
});
