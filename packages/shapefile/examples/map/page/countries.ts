/** The countries, and the sets of colors to choose from. Each set is a style of the layer. */
import type { FeatureRule, NamedStyle } from "@map-worker/features";
import type { FoundRecord } from "@map-worker/shapefile";

import { COUNTRIES } from "../files.js";
import type { FirstLayer } from "./natural-earth.js";

/** Natural Earth has a number from 1 to 7 for each country, which its neighbors do not have. */
const NUMBER = "MAPCOLOR7";

/** A rule for each of the seven numbers. They have no title, since the numbers mean nothing. */
const sevenColors = (...colors: readonly string[]): readonly FeatureRule[] =>
  colors.map((fill, index) => ({
    filter: { op: "=", field: NUMBER, value: index + 1 },
    style: { fill },
  }));

const continent = (title: string, fill: string, value = title): FeatureRule => ({
  title,
  filter: { op: "=", field: "CONTINENT", value },
  style: { fill },
});

/** The groups begin with a number, such as "3. Upper middle income". */
const income = (title: string, fill: string, ...numbers: readonly number[]): FeatureRule => ({
  title,
  filter: {
    op: "or",
    filters: numbers.map((number) => ({ op: "like", field: "INCOME_GRP", pattern: `${number}.%` })),
  },
  style: { fill },
});

const people = (title: string, fill: string, value: number): FeatureRule => ({
  title,
  filter: { op: ">=", field: "POP_EST", value },
  style: { fill },
});

const NO_DATA: FeatureRule = { title: "Not known", style: { fill: "#d4d4d4" } };

export interface ColorSet extends NamedStyle {
  readonly title: string;
}

/** The first one is what the map begins with. */
export const COLOR_SETS: readonly [ColorSet, ...ColorSet[]] = [
  {
    name: "soft",
    title: "Soft",
    rules: sevenColors("#f7c8b4", "#fbe5a6", "#cbe2b0", "#b3dcd8", "#c0cdec", "#dfc5e6", "#f3b9c9"),
  },
  {
    name: "bright",
    title: "Bright",
    rules: sevenColors("#ef7d57", "#f6c445", "#8cc152", "#37b8a9", "#4a90d9", "#9b72cf", "#e56b9f"),
  },
  {
    name: "earth",
    title: "Earth",
    rules: sevenColors("#cf9f78", "#ead9a8", "#a3b07c", "#7f9f92", "#b9836a", "#d8bd8a", "#8c8f6a"),
  },
  {
    name: "sea",
    title: "Sea",
    rules: sevenColors("#bfe3ea", "#7fc4d4", "#a5d8c3", "#4f9fbc", "#d8ecd9", "#6fb5a0", "#8fb3dc"),
  },
  // Continents that touch each other also differ for people who are color-blind.
  {
    name: "continents",
    title: "By continent",
    rules: [
      continent("Africa", "#008a17"),
      continent("Asia", "#f2a600"),
      continent("Europe", "#257de0"),
      continent("North America", "#00b894"),
      continent("South America", "#f47230"),
      continent("Oceania", "#6a4ce2"),
      continent("Antarctica", "#a3a3a3"),
      continent("Islands far from all of them", "#ee7fac", "Seven seas (open ocean)"),
    ],
  },
  {
    name: "people",
    title: "By number of people",
    rules: [
      people("100 million and more", "#0f4a96", 1e8),
      people("30 to 100 million", "#1b64be", 3e7),
      people("10 to 30 million", "#257de0", 1e7),
      people("1 to 10 million", "#519ced", 1e6),
      people("Less than 1 million", "#84b9f3", 0),
      NO_DATA,
    ],
  },
  {
    name: "income",
    title: "By income",
    rules: [
      income("High", "#0b5c2b", 1, 2),
      income("Upper middle", "#238745", 3),
      income("Lower middle", "#4ba862", 4),
      income("Low", "#7cc48a", 5),
      NO_DATA,
    ],
  },
];

export const COUNTRY_LAYER = {
  layer: {
    name: "countries",
    title: "Countries",
    levels: [{ data: COUNTRIES[0], maxScaleDenominator: 10_000_000 }, { data: COUNTRIES[1] }],
    style: { stroke: "#ffffff", strokeWidth: 1 },
    styles: COLOR_SETS,
  },
  bytes: 12_100_000,
  hint: "Borders as Natural Earth has them: who is in control, not who claims an area.",
} as const satisfies FirstLayer;

/** The columns to show, of 168, and what they are for people. */
const COLUMNS: Readonly<Record<string, string>> = {
  NAME_LONG: "Name",
  SOVEREIGNT: "Belongs to",
  CONTINENT: "Continent",
  POP_EST: "People",
  INCOME_GRP: "Income",
  [NUMBER]: "Color number",
};

/** A country with only what is of interest. */
export function shortened({ properties, ...record }: FoundRecord): FoundRecord {
  const chosen = Object.entries(COLUMNS).map(([column, title]) => {
    const value = properties[column];
    return [title, typeof value === "number" ? value.toLocaleString() : value];
  });
  return { ...record, properties: Object.fromEntries(chosen) };
}
