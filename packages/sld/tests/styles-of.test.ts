import type { NamedStyle } from "@map-worker/features";
import { type SldStyles, stylesOf } from "@map-worker/sld";
import { describe, expect, expectTypeOf, it } from "vitest";

import {
  area,
  fill,
  filter,
  is,
  label,
  line,
  mark,
  REST,
  rule,
  scales,
  sld,
  stroke,
} from "./sld-xml.ts";

const [RED, GREEN, BLUE] = ["#ff0000", "#00ff00", "#0000ff"] as const;
const only = (color: string) => ({ fill: color, stroke: "none" });
const people = (operator: string, value: number) => filter(is(operator, "people", value));

/** The rules of the only style. */
const rulesOf = (...passes: readonly string[]) => stylesOf(sld(...passes)).styles[0]?.rules;
const reportsOf = (...passes: readonly string[]) => stylesOf(sld(...passes)).reports;
/** What the rules draw, with their titles. */
const drawn = (...passes: readonly string[]) =>
  rulesOf(...passes)?.map(({ title, style }) => [title, style]);

const inclusion = (where: string) => `<VendorOption name="inclusion">${where}</VendorOption>`;
const named = (name: string, color: string) =>
  `<UserStyle>${name}<FeatureTypeStyle>${rule("All", "", area(fill(color)))}</FeatureTypeStyle></UserStyle>`;

const others = (conditions = "") => rule("Others", REST + conditions, area(fill(BLUE)));
const titles = (...passes: readonly string[]) => rulesOf(...passes)?.map(({ title }) => title);

describe("stylesOf", () => {
  it("gives the styles for a layer", () => {
    const { styles, reports } = stylesOf(
      sld(
        rule("Few", people("LessThan", 5), area(fill(RED), stroke("#333333", 0.5))),
        rule("Many", people("GreaterThanOrEqualTo", 5), area(fill(BLUE, 0.5))),
      ),
    );
    expect(styles).toEqual([
      {
        name: "test",
        title: "A test",
        rules: [
          {
            title: "Few",
            filter: { op: "<", field: "people", value: "5" },
            style: { fill: RED, stroke: "#333333", strokeWidth: 0.5 },
          },
          {
            title: "Many",
            filter: { op: ">=", field: "people", value: "5" },
            style: { fill: "#0000ff80", stroke: "none" },
          },
        ],
      },
    ]);
    expect(reports).toEqual([]);
    expectTypeOf(stylesOf).returns.toEqualTypeOf<SldStyles>();
    expectTypeOf<SldStyles["styles"]>().toEqualTypeOf<readonly NamedStyle[]>();
  });

  it("reads version 1.1.0 too", () => {
    const { styles, reports } = stylesOf(`<StyledLayerDescriptor version="1.1.0"
      xmlns="http://www.opengis.net/sld" xmlns:se="http://www.opengis.net/se" xmlns:ogc="http://www.opengis.net/ogc">
      <NamedLayer><se:Name>roads</se:Name><UserStyle><se:FeatureTypeStyle><se:Rule>
        <se:Name>all</se:Name><se:Description><se:Title>Roads</se:Title></se:Description>
        <se:LineSymbolizer><se:Stroke><se:SvgParameter name="stroke">#00ff00</se:SvgParameter></se:Stroke></se:LineSymbolizer>
      </se:Rule></se:FeatureTypeStyle></UserStyle></NamedLayer></StyledLayerDescriptor>`);
    expect(reports).toEqual([]);
    // Without a name of its own, it has that of the layer.
    expect(styles).toEqual([
      {
        name: "roads",
        rules: [{ title: "Roads", style: { fill: "none", stroke: GREEN, strokeWidth: 1 } }],
      },
    ]);
  });

  it("draws points as circles", () => {
    expect(drawn(rule("Towns", "", mark("circle", 8, fill(RED), stroke(BLUE, 2))))).toEqual([
      ["Towns", { fill: RED, stroke: BLUE, strokeWidth: 2, pointRadius: 4 }],
    ]);
  });

  it("has the scales of a rule", () => {
    expect(rulesOf(rule("Near", scales(100, 5000), area(fill(RED))))).toEqual([
      {
        title: "Near",
        minScaleDenominator: 100,
        maxScaleDenominator: 5000,
        style: only(RED),
      },
    ]);
  });

  it("puts what several symbolizers draw together", () => {
    expect(drawn(rule("Both", "", area(fill(RED)), line(stroke(BLUE, 2))))).toEqual([
      ["Both", { fill: RED, stroke: BLUE, strokeWidth: 2 }],
    ]);
  });
});

describe("the order of rules", () => {
  const few = rule("Few", people("LessThan", 5), area(fill(RED)));
  const some = rule("Some", people("LessThan", 50), area(fill(GREEN)));

  it("is turned around when several can fit, since the last is on top", () => {
    expect(rulesOf(few + some)?.map(({ title }) => title)).toEqual(["Some", "Few"]);
    expect(reportsOf(few + some)).toEqual([
      'Style "test": several rules can fit the same feature, and only the last of them is drawn',
    ]);
  });

  it("stays when only one can fit, so that the legend has it too", () => {
    const more = rule("More", people("GreaterThanOrEqualTo", 5), area(fill(GREEN)));
    expect(rulesOf(few + more)?.map(({ title }) => title)).toEqual(["Few", "More"]);
    expect(reportsOf(few + more)).toEqual([]);
    const at = (title: string, from: number, to: number) =>
      rule(title, people("LessThan", 5) + scales(from, to), area(fill(RED)));
    expect(rulesOf(at("Near", 0, 10) + at("Far", 10, 20))?.map(({ title }) => title)).toEqual([
      "Near",
      "Far",
    ]);
  });

  it("has the rule for the rest at the end", () => {
    expect(
      rulesOf(others() + few)?.map(({ title, filter: own }) => [title, own !== undefined]),
    ).toEqual([
      ["Few", true],
      ["Others", false],
    ]);
  });

  it("does not give the rest to features of a rule that draws nothing here", () => {
    const rules = rulesOf(
      rule("Named", people("LessThan", 5), label) + rule("Others", REST, area(fill(BLUE))),
    );
    expect(rules).toEqual([
      expect.objectContaining({ title: "Named", style: { fill: "none", stroke: "none" } }),
      { title: "Others", style: only(BLUE) },
    ]);
  });

  it("leaves out the rest too when the filter of another rule cannot be translated", () => {
    const place = filter("<ogc:BBOX><ogc:PropertyName>geom</ogc:PropertyName></ogc:BBOX>");
    const { styles, reports } = stylesOf(
      sld(few + rule("Here", place, area(fill(GREEN))) + rule("Others", REST, area(fill(BLUE)))),
    );
    expect(styles[0]?.rules?.map(({ title }) => title)).toEqual(["Few"]);
    expect(reports).toHaveLength(2);
    expect(reports[1]).toMatch(/^Style "test", rule 3 \("Others"\): it is left out/);
  });

  it("is kept with the option of GeoServer for only the first rule", () => {
    const option = `<VendorOption name="ruleEvaluation">first</VendorOption>`;
    const { styles, reports } = stylesOf(
      sld(few + some + rule("All", "", area(fill(BLUE))) + option),
    );
    expect(styles[0]?.rules?.map(({ title }) => title)).toEqual(["Few", "Some", "All"]);
    expect(reports).toEqual([]);
  });
});

describe("a rule for all features beside others", () => {
  const few = rule("Few", people("LessThan", 5), area(fill(RED)));
  const border = line(stroke("#333333", 2));

  it("is drawn with each of them, such as a border", () => {
    const expected = [
      ["Few", { fill: RED, stroke: "#333333", strokeWidth: 2 }],
      ["Border", { fill: "none", stroke: "#333333", strokeWidth: 2 }],
    ];
    expect(drawn(few + rule("Border", "", border))).toEqual(expected);
    expect(drawn(rule("Border", "", border) + few)).toEqual(expected);
    expect(drawn(few, rule("Border", "", border))).toEqual(expected);
    expect(reportsOf(few, rule("Border", "", border))).toEqual([]);
  });

  it("is no rule of its own when each feature has another one", () => {
    expect(titles(few + others(), rule("Border", "", border))).toEqual(["Few", "Others"]);
    // Nearer than that, there are features without another one.
    expect(titles(few + others(scales(1000)), rule("Border", "", border))).toEqual([
      "Few",
      "Others",
      "Border",
    ]);
  });

  it("is drawn with them only at its scales", () => {
    const rules = rulesOf(few, rule("Border", scales(undefined, 1000), border));
    expect(rules).toEqual([
      expect.objectContaining({
        title: "Few",
        maxScaleDenominator: 1000,
        style: { fill: RED, stroke: "#333333", strokeWidth: 2 },
      }),
      expect.objectContaining({ title: "Few", minScaleDenominator: 1000, style: only(RED) }),
      expect.objectContaining({ title: "Border", maxScaleDenominator: 1000 }),
    ]);
  });

  it("covers those before it", () => {
    expect(drawn(few + rule("All", "", area(fill(BLUE))))).toEqual([
      ["Few", only(BLUE)],
      ["All", only(BLUE)],
    ]);
  });

  it("does not matter when it only has labels", () => {
    expect(drawn(few + rule("Names", "", label))).toEqual([["Few", only(RED)]]);
  });
});

describe("what is left out is reported", () => {
  const dashes = `<CssParameter name="stroke-dasharray">5 2</CssParameter>`;
  const image = `<PointSymbolizer><Graphic><ExternalGraphic><OnlineResource xlink:href="a.png"/><Format>image/png</Format></ExternalGraphic><Size>20</Size></Graphic></PointSymbolizer>`;
  const pattern = `<Fill><GraphicFill><Graphic><Mark><WellKnownName>shape://slash</WellKnownName>${stroke(GREEN)}</Mark></Graphic></GraphicFill></Fill>`;

  it.each([
    ["labels", area(fill(RED)) + label, "its labels are left out", only(RED)],
    [
      "dashes",
      line(stroke(RED, 2, dashes)),
      "its dashes are drawn as a solid line",
      { fill: "none", stroke: RED, strokeWidth: 2 },
    ],
    [
      "other marks",
      mark("square", 10, fill(RED)),
      'its symbol "square" is drawn as a circle',
      { fill: RED, stroke: "none", pointRadius: 5 },
    ],
    [
      "images",
      image,
      "its image is drawn as a circle",
      { fill: "#808080", stroke: "none", pointRadius: 10 },
    ],
    ["patterns", area(pattern), "its pattern is drawn as a plain color", only(GREEN)],
    [
      "a line below another",
      line(stroke(BLUE, 5)) + line(stroke(RED, 3)),
      "only the upper one of its lines is drawn",
      { fill: "none", stroke: RED, strokeWidth: 3 },
    ],
    [
      "a symbol in an area",
      area(fill(RED)) + mark("circle", 4, fill(BLUE)),
      "its symbol is left out, since it draws areas or lines too",
      only(RED),
    ],
    [
      "sizes on the ground",
      `<LineSymbolizer uom="http://www.opengeospatial.org/se/units/metre">${stroke(RED, 40)}</LineSymbolizer>`,
      "its sizes are on the ground, and are not used",
      { fill: "none", stroke: RED, strokeWidth: 1 },
    ],
    [
      "values of a feature",
      `<LineSymbolizer><Stroke><CssParameter name="stroke"><ogc:PropertyName>COLOR</ogc:PropertyName></CssParameter></Stroke></LineSymbolizer>`,
      'stroke: the property "COLOR" depends on the feature, so the value of the standard is used',
      { fill: "none", stroke: "#000000", strokeWidth: 1 },
    ],
  ])("%s", (_, symbolizers, message, style) => {
    const { styles, reports } = stylesOf(sld(rule("One", "", symbolizers)));
    expect(styles[0]?.rules).toEqual([{ title: "One", style }]);
    expect(reports).toEqual([`Style "test", rule 1 ("One"): ${message}`]);
  });

  it("a style without anything to draw", () => {
    const { styles, reports } = stylesOf(sld(rule("Heights", "", "<RasterSymbolizer/>")));
    expect(styles).toEqual([]);
    expect(reports).toEqual([
      'Style "test", rule 1 ("Heights"): its colors are for images, and are left out',
      'Style "test": it is left out, since there is nothing to draw',
    ]);
  });

  it("what cannot be read", () => {
    const { reports } = stylesOf(sld(rule("One", "", area(fill(RED)) + "<Sparkles/>")));
    expect(reports).toEqual([expect.stringMatching(/Sparkles.*unknown element/)]);
  });

  it("but not what is only for the legend, or only for the map", () => {
    const { styles, reports } = stylesOf(
      sld(
        `<Rule>${area(fill(RED))}${inclusion("mapOnly")}</Rule><Rule>${area(fill(BLUE))}${inclusion("legendOnly")}</Rule>`,
      ),
    );
    expect(styles[0]?.rules).toEqual([{ style: only(RED) }]);
    expect(reports).toEqual([]);
  });
});

describe("a document with several styles", () => {
  const document = `<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld">
    <NamedLayer><Name>a</Name>${named("<Name>x</Name>", RED)}${named("", GREEN)}</NamedLayer>
    <NamedLayer><Name>b</Name>${named("<Name>x</Name>", BLUE)}<NamedStyle><Name>there</Name></NamedStyle></NamedLayer>
  </StyledLayerDescriptor>`;

  it("gives each a name of its own", () => {
    const { styles, reports } = stylesOf(document);
    expect(styles.map(({ name }) => name)).toEqual(["x", "a", "x 2"]);
    expect(reports).toEqual(['Style "there": it is only a name, and is left out']);
  });

  it("can give those of one layer only", () => {
    expect(stylesOf(document, { layer: "b" }).styles).toEqual([
      { name: "x", rules: [{ title: "All", style: only(BLUE) }] },
    ]);
    expect(stylesOf(document, { layer: "c" })).toEqual({
      styles: [],
      reports: ['There is no layer "c" in it'],
    });
  });

  it("fails when it is something else", () => {
    expect(() => stylesOf("<kml/>")).toThrow();
    expect(() => stylesOf("no XML")).toThrow();
  });
});
