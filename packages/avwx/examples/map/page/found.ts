/** What is at the place of a click. */
import type { AvwxContract } from "@map-worker/avwx";

type Properties = AvwxContract["info"]["application/geo+json"]["features"][number]["properties"];

function paragraph(text: string, name = ""): HTMLParagraphElement {
  const element = document.createElement("p");
  element.textContent = text;
  element.className = name;
  return element;
}

export function showFound(section: HTMLElement, reports: readonly Properties[]): void {
  section.replaceChildren(
    ...(reports.length === 0
      ? [paragraph("There is no report here.", "hint")]
      : reports.map(({ label, rawText }) => {
          const article = document.createElement("article");
          article.append(paragraph(String(label)));
          // G-AIRMETs have no text.
          if (typeof rawText === "string") {
            article.append(paragraph(rawText, "raw"));
          }
          return article;
        })),
  );
}
