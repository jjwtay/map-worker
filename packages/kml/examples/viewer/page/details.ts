/** What there is to know about the selected placemark. */
import type { WfsFeature } from "@map-worker/wfs";

import { find } from "./find.js";

/** The text of a description, which can be a whole page of HTML. Nothing of it is run or loaded. */
function textOf(html: string): string {
  const { body } = new DOMParser().parseFromString(html, "text/html");
  for (const hidden of body.querySelectorAll("script, style")) {
    hidden.remove();
  }
  for (const end of body.querySelectorAll("br, p, div, tr, li, h1, h2, h3")) {
    end.append("\n");
  }
  return (body.textContent ?? "")
    .replaceAll(/[^\S\n]+/g, " ")
    .replaceAll(/\s*\n\s*/g, "\n")
    .trim();
}

export function showDetails(feature: WfsFeature | undefined): void {
  const { node: _node, name, description, ...values } = feature?.properties ?? {};
  find("#details", HTMLElement).hidden = feature === undefined;
  find("#details-name", HTMLElement).textContent = `${name ?? ""}`;
  find("#details-text", HTMLElement).textContent =
    typeof description === "string" ? textOf(description) : "";
  find("#details-data", HTMLElement).replaceChildren(
    ...Object.entries(values).flatMap(([key, value]) => {
      // The other placemarks of the file have a value for it.
      if (value === null) {
        return [];
      }
      const [term, detail] = [document.createElement("dt"), document.createElement("dd")];
      term.textContent = key;
      detail.textContent = String(value);
      return [term, detail];
    }),
  );
}
