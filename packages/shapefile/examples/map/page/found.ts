/** What is at the place of a click. */
import type { FoundRecord } from "@map-worker/shapefile";

export interface FoundIn {
  /** The title of the layer. */
  readonly title: string;
  readonly records: readonly FoundRecord[];
}

function hint(text: string): HTMLParagraphElement {
  const element = document.createElement("p");
  element.textContent = text;
  element.className = "hint";
  return element;
}

function articleOf(title: string, { id, properties }: FoundRecord): HTMLElement {
  const [article, heading, list] = [
    document.createElement("article"),
    document.createElement("h2"),
    document.createElement("dl"),
  ];
  heading.textContent = id === undefined ? title : `${title}, record ${id}`;
  for (const [name, value] of Object.entries(properties)) {
    if (value !== null && value !== "") {
      const [term, text] = [document.createElement("dt"), document.createElement("dd")];
      term.textContent = name;
      text.textContent = String(value);
      list.append(term, text);
    }
  }
  article.append(heading, list);
  return article;
}

export function showFound(section: HTMLElement, found: readonly FoundIn[]): void {
  const articles = found.flatMap(({ title, records }) =>
    records.map((record) => articleOf(title, record)),
  );
  section.replaceChildren(...(articles.length === 0 ? [hint("There is nothing here.")] : articles));
}
