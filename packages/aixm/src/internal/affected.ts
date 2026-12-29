/**
 * Finds what the change of another feature affects. A NOTAM that closes a runway changes a direction of
 * it, which has no place, but the surface of the runway does.
 */
import type { Item } from "./items.js";

/** What counts as a change of what it belongs to. The change of one surface does not affect the others. */
const SPREADS = "RunwayDirection";

/** Gives the keys of the features whose change affects an item. */
export function affectedBy(items: Iterable<Item>): (item: Item) => readonly string[] {
  const changes = new Map<string, Set<string>>();
  for (const { key, type, fields, owners } of items) {
    if (fields.isChanged === true) {
      for (const changed of type === SPREADS ? owners : [key]) {
        changes.set(changed, (changes.get(changed) ?? new Set()).add(key));
      }
    }
  }
  return ({ type, owners }) =>
    type === SPREADS
      ? []
      : [...new Set(owners.flatMap((owner) => [...(changes.get(owner) ?? [])]))];
}
