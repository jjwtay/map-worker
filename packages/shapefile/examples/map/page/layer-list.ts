/** The layers, whether each is shown, and how far its files are read. */
import type { ShapefileStatus } from "@map-worker/shapefile";

export interface ListedLayer {
  readonly name: string;
  readonly title: string;
  readonly hint?: string;
  /** How many bytes its files have together, when that is known. */
  readonly bytes?: number;
  /** Without it, the layer cannot be removed. */
  readonly onRemove?: () => void;
}

const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

function textOf(status: ShapefileStatus, all: number | undefined): string {
  switch (status.type) {
    case "loading":
      return `Loading… ${megabytes(status.bytes)}`;
    case "loaded": {
      const { features, read, problems, warnings } = status;
      // For files on the computer of the user, it does not matter how much was read.
      const parts = all === undefined ? "" : `, ${megabytes(read)} of ${megabytes(all)} read`;
      return [
        `${features.toLocaleString()} shapes${parts}`,
        ...(problems === 0 ? [] : [`${problems} problems in the files`]),
        ...warnings,
      ].join(". ");
    }
    case "failed":
      return status.message;
  }
}

interface Row {
  readonly element: HTMLLIElement;
  readonly box: HTMLInputElement;
  readonly status: HTMLElement;
  readonly layer: ListedLayer;
}

export class LayerList {
  readonly #rows = new Map<string, Row>();
  readonly #list: HTMLElement;
  readonly #onChange: () => void;

  constructor(list: HTMLElement, onChange: () => void) {
    this.#list = list;
    this.#onChange = onChange;
  }

  /** The names of the layers that are shown, the lowest first. */
  get shown(): readonly string[] {
    return [...this.#rows].flatMap(([name, { box }]) => (box.checked ? name : []));
  }

  get names(): readonly string[] {
    return [...this.#rows.keys()];
  }

  titleOf(name: string): string {
    return this.#rows.get(name)?.layer.title ?? name;
  }

  add(layer: ListedLayer): void {
    const [element, label, box, status] = [
      document.createElement("li"),
      document.createElement("label"),
      document.createElement("input"),
      document.createElement("small"),
    ];
    box.type = "checkbox";
    box.checked = true;
    box.addEventListener("change", this.#onChange);
    label.append(box, ` ${layer.title}`);
    const { onRemove } = layer;
    if (onRemove !== undefined) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Remove";
      button.setAttribute("aria-label", `Remove ${layer.title}`);
      button.addEventListener("click", onRemove);
      element.append(button);
    }
    element.append(label, status);
    if (layer.hint !== undefined) {
      const hint = document.createElement("small");
      hint.textContent = layer.hint;
      element.append(hint);
    }
    // The topmost on the map is the topmost here.
    this.#list.prepend(element);
    this.#rows.set(layer.name, { element, box, status, layer });
    this.show(layer.name, { type: "loading", bytes: 0 });
    this.#onChange();
  }

  remove(name: string): void {
    this.#rows.get(name)?.element.remove();
    this.#rows.delete(name);
    this.#onChange();
  }

  /** Puts something below a layer, such as its legend. */
  append(name: string, element: HTMLElement): void {
    this.#rows.get(name)?.element.append(element);
  }

  show(name: string, status: ShapefileStatus): void {
    const row = this.#rows.get(name);
    if (row !== undefined) {
      row.element.dataset["status"] = status.type;
      const text = textOf(status, row.layer.bytes);
      if (row.status.textContent !== text) {
        row.status.textContent = text;
      }
    }
  }
}
