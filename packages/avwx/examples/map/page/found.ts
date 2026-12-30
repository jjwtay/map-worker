/** What is at the place of a click. */
import type { AvwxContract } from "@map-worker/avwx";

import { element } from "../../../../../examples/shared/page/index.js";

type Properties = AvwxContract["info"]["application/geo+json"]["features"][number]["properties"];

export function showFound(section: HTMLElement, reports: readonly Properties[]): void {
  section.replaceChildren(
    ...(reports.length === 0
      ? [element("p", { className: "hint" }, "There is no report here.")]
      : reports.map(({ label, rawText }) =>
          element(
            "article",
            {},
            element("p", {}, String(label)),
            // G-AIRMETs have no text.
            ...(typeof rawText === "string" ? [element("p", { className: "raw" }, rawText)] : []),
          ),
        )),
  );
}
