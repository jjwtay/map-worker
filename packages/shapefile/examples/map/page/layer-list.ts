/** The layers, whether each is shown, and how far its files are read. */
import type { ShapefileStatus } from "@map-worker/shapefile";

import { element } from "../../../../../examples/shared/page/index.js";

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
  readonly row: HTMLLIElement;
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
    const { name, title, hint, onRemove } = layer;
    const box = element("input", { type: "checkbox", checked: true });
    box.addEventListener("change", this.#onChange);
    const status = element("small");
    const row = element("li", {}, element("label", {}, box, ` ${title}`), status);
    if (onRemove !== undefined) {
      const button = element("button", { type: "button", onclick: onRemove }, "Remove");
      button.setAttribute("aria-label", `Remove ${title}`);
      row.prepend(button);
    }
    if (hint !== undefined) {
      row.append(element("small", {}, hint));
    }
    // The topmost on the map is the topmost here.
    this.#list.prepend(row);
    this.#rows.set(name, { row, box, status, layer });
    this.show(name, { type: "loading", bytes: 0 });
    this.#onChange();
  }

  remove(name: string): void {
    this.#rows.get(name)?.row.remove();
    this.#rows.delete(name);
    this.#onChange();
  }

  /** Puts something below a layer, such as its legend. */
  append(name: string, below: HTMLElement): void {
    this.#rows.get(name)?.row.append(below);
  }

  show(name: string, status: ShapefileStatus): void {
    const listed = this.#rows.get(name);
    if (listed !== undefined) {
      listed.row.dataset["status"] = status.type;
      const text = textOf(status, listed.layer.bytes);
      if (listed.status.textContent !== text) {
        listed.status.textContent = text;
      }
    }
  }
}
