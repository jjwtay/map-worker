/**
 * Generates the API reference pages of the documentation site from the
 * TSDoc comments in each package's source.
 *
 * The public API is what the entry points of the packages export. The exports
 * are read with the TypeScript 7 API (`typescript/sync`), following
 * re-exports to the declarations, and each doc comment is read as written,
 * so `{@link}` references become links between pages.
 *
 * Run `npm run docs:api` (part of `npm run docs:build` and `docs:dev`) to
 * write `docs/api/*.md`. It exits with 1 when an export has no
 * doc comment.
 */
import { fileURLToPath } from "node:url";

import { writeApiDocs } from "./api/write.ts";

export { extractApi } from "./api/extract.ts";
export type * from "./api/model.ts";
export { API_PACKAGES, PACKAGE_PAGES, REPOSITORY } from "./api/packages.ts";
export { renderApiPage } from "./api/render.ts";
export { undocumented } from "./api/undocumented.ts";
export { writeApiDocs } from "./api/write.ts";

if (import.meta.main) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const { packages, missing } = await writeApiDocs(root);
  const count = packages.reduce((sum, pkg) => sum + pkg.exports.length, 0);
  console.log(`Wrote the API reference of ${packages.length} entry points (${count} exports)`);
  if (missing.length > 0) {
    console.error(`Exports without a doc comment:\n  ${missing.join("\n  ")}`);
    process.exitCode = 1;
  }
}
