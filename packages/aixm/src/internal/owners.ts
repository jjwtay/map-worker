/** What a feature is a part of. */
import type { AixmProperties } from "@aixm-ts/geojson";

import { valueAt } from "./values.js";

/** The property with the link from a part to what it belongs to. */
const OWNERS: ReadonlyMap<string, string> = new Map([
  ["RunwayDirection", "usedRunway"],
  ["RunwayElement", "associatedRunway"],
  ["TaxiwayElement", "associatedTaxiway"],
  ["ApronElement", "associatedApron"],
]);

/** The keys of the features that one belongs to. */
export function ownersOf(properties: AixmProperties): readonly string[] {
  const name = OWNERS.get(properties["@type"]);
  if (name === undefined) {
    return [];
  }
  const found = valueAt(properties, name);
  const links: readonly unknown[] = Array.isArray(found) ? found : [found];
  return links.flatMap((link) => {
    const href = valueAt(link, "href");
    return typeof href === "string" ? [href.replace(/^urn:uuid:/i, "").toLowerCase()] : [];
  });
}
