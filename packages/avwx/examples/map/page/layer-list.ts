/** The layers, whether each is shown, and how its loading goes. */
import type { AvwxProduct, AvwxStatus } from "@map-worker/avwx";

export interface ListedLayer {
  readonly name: AvwxProduct;
  readonly title: string;
  readonly isShown: boolean;
}

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function textOf(status: AvwxStatus): string {
  switch (status.type) {
    case "loading":
      return "Loading…";
    case "loaded": {
      const problems = status.problems === 0 ? "" : `, ${status.problems} not readable`;
      return `${status.reports.toLocaleString()} reports, loaded at ${timeOf(status.loadedAt)}${problems}`;
    }
    case "failed": {
      const old =
        status.loadedAt === undefined
          ? "Nothing is loaded"
          : `OLD: ${status.reports.toLocaleString()} reports from ${timeOf(status.loadedAt)}`;
      return `${old}. ${status.message}. Next try at ${timeOf(status.retryAt)}.`;
    }
  }
}

export class LayerList {
  readonly #boxes = new Map<string, HTMLInputElement>();
  readonly #rows = new Map<string, HTMLLIElement>();

  constructor(list: HTMLElement, layers: readonly ListedLayer[], onChange: () => void) {
    for (const { name, title, isShown } of layers) {
      const [row, label, box, status] = [
        document.createElement("li"),
        document.createElement("label"),
        document.createElement("input"),
        document.createElement("small"),
      ];
      box.type = "checkbox";
      box.checked = isShown;
      box.addEventListener("change", onChange);
      label.append(box, ` ${title}`);
      row.append(label, status);
      list.append(row);
      this.#boxes.set(name, box);
      this.#rows.set(name, row);
      this.show(name, { type: "loading" });
    }
  }

  /** The names of the layers that are shown. */
  get shown(): readonly string[] {
    return [...this.#boxes].flatMap(([name, { checked }]) => (checked ? name : []));
  }

  /** Puts something below a layer, such as its legend. */
  append(name: string, element: HTMLElement): void {
    this.#rows.get(name)?.append(element);
  }

  show(name: string, status: AvwxStatus): void {
    const row = this.#rows.get(name);
    const text = row?.querySelector("small");
    if (row && text) {
      row.dataset["status"] = status.type;
      text.textContent = textOf(status);
    }
  }
}
