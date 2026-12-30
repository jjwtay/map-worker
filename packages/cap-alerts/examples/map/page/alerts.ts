/** The texts of alerts: those at the place of a click, and those that are not on the map. */
import type { CapAlertsContract } from "@map-worker/cap-alerts";

import { element } from "../../../../../examples/shared/page/index.js";

export type Alert = CapAlertsContract["info"]["application/geo+json"]["features"][number];

const paragraph = (text: string, className = ""): HTMLParagraphElement =>
  element("p", { className }, text);

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });

function articleOf({ properties }: Alert): HTMLElement {
  const text = (name: string): string => String(properties[name] ?? "");
  const [onset, expires] = [text("onset"), text("expires")];
  const times = [onset && `from ${timeOf(onset)}`, expires && `until ${timeOf(expires)}`];
  const texts = [text("headline"), text("description"), text("instruction")];
  return element(
    "article",
    {},
    paragraph(text("label"), "label"),
    paragraph(text("areaDesc")),
    paragraph(times.filter((time) => time !== "").join(" "), "hint"),
    ...texts.filter((one) => one !== "").map((one) => paragraph(one, "text")),
  );
}

/** Fills a section with alerts, or with a text when there are none. */
export function showAlerts(section: HTMLElement, alerts: readonly Alert[], none: string): void {
  section.replaceChildren(
    ...(alerts.length === 0 ? [paragraph(none, "hint")] : alerts.map(articleOf)),
  );
}
