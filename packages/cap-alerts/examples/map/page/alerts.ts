/** The texts of alerts: those at the place of a click, and those that are not on the map. */
import type { CapAlertsContract } from "@map-worker/cap-alerts";

export type Alert = CapAlertsContract["info"]["application/geo+json"]["features"][number];

function paragraph(text: string, name = ""): HTMLParagraphElement {
  const element = document.createElement("p");
  element.textContent = text;
  element.className = name;
  return element;
}

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });

function articleOf({ properties }: Alert): HTMLElement {
  const text = (name: string): string => String(properties[name] ?? "");
  const article = document.createElement("article");
  const [onset, expires] = [text("onset"), text("expires")];
  const times = [onset && `from ${timeOf(onset)}`, expires && `until ${timeOf(expires)}`];
  const texts = [text("headline"), text("description"), text("instruction")];
  article.append(
    paragraph(text("label"), "label"),
    paragraph(text("areaDesc")),
    paragraph(times.filter((time) => time !== "").join(" "), "hint"),
    ...texts.filter((one) => one !== "").map((one) => paragraph(one, "text")),
  );
  return article;
}

/** Fills a section with alerts, or with a text when there are none. */
export function showAlerts(section: HTMLElement, alerts: readonly Alert[], none: string): void {
  section.replaceChildren(
    ...(alerts.length === 0 ? [paragraph(none, "hint")] : alerts.map(articleOf)),
  );
}
