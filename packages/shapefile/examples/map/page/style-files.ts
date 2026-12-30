/** Sets of colors from files with SLD, which people drop on the map. */
import { stylesOf } from "@map-worker/sld";

import { element } from "../../../../../examples/shared/page/index.js";
import type { ColorSet } from "./countries.js";

export const isStyleFile = ({ name }: File): boolean => /\.sld$/i.test(name);

/** A set of colors from a file, and what of it is not drawn as the file says. */
export interface FileColors extends ColorSet {
  readonly reports: readonly string[];
}

let count = 0;

/**
 * Reads a file. Its styles get names of their own here, since those in files are often the same.
 *
 * @throws Error when there is nothing in it for a map.
 */
export async function colorsOf(file: File): Promise<readonly FileColors[]> {
  const { styles, reports } = stylesOf(await file.text());
  if (styles.length === 0) {
    throw new Error(["There is nothing in it that can be drawn.", ...reports].join(" "));
  }
  return styles.map(({ name, title = name, ...style }) => {
    count += 1;
    return { ...style, name: `file-${count}`, title: `${title} (${file.name})`, reports };
  });
}

/** Says what is not drawn as the file says. */
export function reportList(reports: readonly string[]): HTMLDetailsElement {
  return element(
    "details",
    { className: "reports" },
    element("summary", {}, `Not as in the file: ${reports.length}`),
    element("ul", {}, ...reports.map((report) => element("li", {}, report))),
  );
}
