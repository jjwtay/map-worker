/** What is at the place of a click. */
import type { FoundRecord } from "@map-worker/shapefile";

import { element } from "../../../../../examples/shared/page/index.js";

export interface FoundIn {
  /** The title of the layer. */
  readonly title: string;
  readonly records: readonly FoundRecord[];
}

function articleOf(title: string, { id, properties }: FoundRecord): HTMLElement {
  const facts = Object.entries(properties).flatMap(([name, value]) =>
    value === null || value === ""
      ? []
      : [element("dt", {}, name), element("dd", {}, String(value))],
  );
  return element(
    "article",
    {},
    element("h2", {}, id === undefined ? title : `${title}, record ${id}`),
    element("dl", {}, ...facts),
  );
}

export function showFound(section: HTMLElement, found: readonly FoundIn[]): void {
  const articles = found.flatMap(({ title, records }) =>
    records.map((record) => articleOf(title, record)),
  );
  section.replaceChildren(
    ...(articles.length === 0
      ? [element("p", { className: "hint" }, "There is nothing here.")]
      : articles),
  );
}
