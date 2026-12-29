/** Makes what is drawn and found of a feature: one item for each of its geometries. */
import { type AixmProperties, toGeoJson } from "@aixm-ts/geojson";
import type { AixmDocument } from "@aixm-ts/parser";
import type { ChartFeature } from "@aixm-ts/symbols";
import type { FeatureGeometry } from "@map-worker/core/plugin";

import { ownersOf } from "./owners.js";
import { type Fields, valuesOf } from "./fields.js";
import { type Stretch, stretchOf } from "./stretch.js";
import { valueAt } from "./values.js";

export interface Item {
  /** The identifier of its feature, with a number when it is not the first geometry of it. */
  readonly id: string;
  /** The key of its feature. */
  readonly key: string;
  readonly type: string;
  /** In degrees. */
  readonly geometry: FeatureGeometry | null;
  readonly fields: Fields;
  /** Which geometry of its properties it is. The chart needs it for the limits. */
  readonly place: string | undefined;
  /** What `chartRoles` needs of it. Only routes and navaids say something of others. */
  readonly links: ChartFeature | undefined;
  /** The keys of what it is a part of, such as the runway of a surface. */
  readonly owners: readonly string[];
}

export type Member = AixmDocument["message"]["hasMember"][number];

/** The members of one feature, and others that they can have links to. */
export interface Joined {
  readonly key: string;
  /** The names of the files that the members are from, in the same order. */
  readonly files: readonly string[];
  /** What the members are read as, and the message around them. */
  readonly document: AixmDocument;
  readonly members: readonly Member[];
  readonly others: readonly Member[];
}

export interface Converted {
  /** When all of this is the same. */
  readonly stretch: Stretch;
  readonly items: readonly Item[];
  readonly problems: number;
  /** The ids of geometries that there are links to, and that are not here. */
  readonly missing: readonly string[];
}

/** The same for all members of a feature, in all files. */
export function keyOf(member: Member, file: string): string | undefined {
  const feature = member.AbstractAIXMFeature;
  return (
    feature && (feature.identifier?.value.trim().toLowerCase() || `${file}#${feature.id ?? ""}`)
  );
}

function linksOf(properties: AixmProperties): ChartFeature | undefined {
  const type = properties["@type"];
  switch (type) {
    case "RouteSegment":
      return { "@type": type, start: properties.start, end: properties.end };
    case "Navaid":
      return { "@type": type, navaidEquipment: properties.navaidEquipment };
    default:
      return undefined;
  }
}

/** All links to a `gml:id` in a value. */
function idsIn(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const href = valueAt(value, "href");
  const own = typeof href === "string" && href.startsWith("#") ? [href.slice(1)] : [];
  // A list of numbers has nothing in it, and can be long.
  return Array.isArray(value) && typeof value[0] === "number"
    ? own
    : [...own, ...Object.values(value).flatMap(idsIn)];
}

/** GeoJSON has geometries that the map does not. AIXM has none of them. */
const isDrawable = (geometry: object | null): geometry is FeatureGeometry | null =>
  geometry === null || "coordinates" in geometry;

/** Converts the state of a feature at a moment. There is no item when it has none then. */
export function itemsOf(joined: Joined, date: Date): Converted {
  const { key, files, document, members, others } = joined;
  const { stretch, baseline } = stretchOf(members, date);
  const file = files[baseline] ?? "";
  let [problems, isBroken] = [0, false];
  const message = { ...document.message, hasMember: [...members, ...others] };
  // All members were read as the version of the document.
  const { features } = toGeoJson(message as typeof document.message, {
    date,
    errors: "report",
    onReport: ({ error, feature }) => {
      if (error !== undefined && members.some((one) => one.AbstractAIXMFeature === feature)) {
        problems += 1;
        isBroken = true;
      }
    },
  });
  const own = features.filter(({ properties }) => {
    const identifier = properties["@identifier"]?.trim().toLowerCase();
    // One without an identifier is alone, unless there are others for its links.
    return identifier === undefined ? others.length === 0 || key.includes("#") : identifier === key;
  });
  return {
    stretch,
    items: own.flatMap(({ geometry, properties }, index): readonly Item[] =>
      isDrawable(geometry)
        ? [
            {
              id: index === 0 ? key : `${key}.${index}`,
              key,
              type: properties["@type"],
              geometry,
              fields: valuesOf(file, properties, stretch),
              place: properties["@geometry"],
              links: linksOf(properties),
              owners: ownersOf(properties),
            },
          ]
        : [],
    ),
    problems,
    missing: isBroken ? [...new Set(members.flatMap(idsIn))] : [],
  };
}
