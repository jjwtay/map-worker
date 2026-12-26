/** The rule that every export has a doc comment. */
import type { ApiPackage } from "./model.ts";

/** The names of exports that have no doc comment. */
export function undocumented(pkg: ApiPackage): string[] {
  return pkg.exports.filter((entry) => entry.doc.summary === "").map((entry) => entry.name);
}
