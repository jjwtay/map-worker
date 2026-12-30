/** The tree. It has the rows that can be seen, and asks for others when it is scrolled. */
import type { KmlNodeRef } from "@map-worker/kml";

import type { Progress } from "./saves.js";
import { progressText } from "./suggestions.js";
import type { TreeRow } from "./tree.js";

/** The height of a row in pixels, as in the stylesheet. */
const ROW = 28;
/** How many rows there are above and below those that can be seen. */
const MORE = 8;

export interface TreeActions {
  readonly rows: (
    offset: number,
    limit: number,
  ) => Promise<{ readonly total: number; readonly rows: readonly TreeRow[] }>;
  readonly open: (node: KmlNodeRef, open: boolean) => void;
  readonly show: (node: KmlNodeRef, shown: boolean) => void;
  readonly select: (node: KmlNodeRef) => void;
  readonly remove: (layer: string) => void;
  /** Saves the file, or stops that. */
  readonly save: (layer: string) => void;
  /** How far the saving of a file is. */
  readonly saving: (layer: string) => Progress | undefined;
}

const keyOf = ({ layer, node }: KmlNodeRef): string => `${layer}/${node}`;

function statusText(
  { kind, status, shapes, children, image, link }: TreeRow,
  saving?: Progress,
): string {
  if (saving !== undefined) {
    return `⤓ ${progressText(saving)}`;
  }
  if (link?.type === "loading") {
    return "loading";
  }
  if (link?.type === "failed") {
    return "no file";
  }
  if (link?.type === "loaded" && link.outdated !== undefined) {
    return "old";
  }
  if (image !== undefined) {
    const what = kind === "overlay" ? "image" : "icon";
    return image.type === "loading" ? `loading ${what}` : `no ${what}`;
  }
  switch (status?.type) {
    case undefined:
      return children > 0 && shapes > 0 ? shapes.toLocaleString() : "";
    case "loading":
      return progressText(status);
    case "loaded":
      return `${shapes.toLocaleString()} in ${(status.milliseconds / 1000).toFixed(1)} s`;
    case "failed":
      return "failed";
  }
}

function hintOf({ name, kind, status, image, link }: TreeRow): string {
  if (link?.type === "failed") {
    return `${name}: ${link.message}`;
  }
  if (link?.type === "loaded" && link.outdated !== undefined) {
    return `${name}: this is from before, since it could not be refreshed. ${link.outdated}`;
  }
  if (link?.type === "waiting") {
    return `${name}: another file, which is loaded once it is shown, and the map is close enough`;
  }
  if (image?.type === "failed") {
    return `${name}: ${image.message}`;
  }
  if (status?.type === "failed") {
    return `${name}: ${status.message}`;
  }
  if (status?.type === "loaded") {
    const { problems, missingStyles } = status;
    return [
      name,
      ...(problems > 0 ? [`${problems.toLocaleString()} parts could not be read`] : []),
      ...(missingStyles > 0
        ? [`${missingStyles.toLocaleString()} placemarks link to a style that is not there`]
        : []),
    ].join("\n");
  }
  return kind === "other" ? `${name}: this demo does not draw it` : name;
}

/** One row on the page, which can show another node later. */
class RowElement {
  readonly element = document.createElement("div");
  readonly #toggle = document.createElement("button");
  readonly #check = document.createElement("input");
  readonly #name = document.createElement("button");
  readonly #status = document.createElement("span");
  readonly #save = document.createElement("button");
  readonly #remove = document.createElement("button");
  readonly #actions: TreeActions;
  #row: TreeRow;

  constructor(row: TreeRow, actions: TreeActions) {
    this.#row = row;
    this.#actions = actions;
    this.element.role = "treeitem";
    this.element.className = "row";
    for (const [button, className] of [
      [this.#toggle, "toggle"],
      [this.#name, "name"],
      [this.#save, "save"],
      [this.#remove, "remove"],
    ] as const) {
      button.type = "button";
      button.className = className;
    }
    this.#check.type = "checkbox";
    this.#status.className = "status";
    this.#remove.textContent = "×";
    this.#toggle.addEventListener("click", () => actions.open(this.#row, this.#row.open !== true));
    this.#check.addEventListener("change", () => actions.show(this.#row, this.#check.checked));
    this.#name.addEventListener("click", () => actions.select(this.#row));
    this.#save.addEventListener("click", () => actions.save(this.#row.layer));
    this.#remove.addEventListener("click", () => actions.remove(this.#row.layer));
    this.element.append(
      this.#toggle,
      this.#check,
      this.#name,
      this.#status,
      this.#save,
      this.#remove,
    );
  }

  update(row: TreeRow, place: number, isSelected: boolean): void {
    this.#row = row;
    const { element } = this;
    const { name, kind, depth, open, shown, status } = row;
    element.style.top = `${place * ROW}px`;
    element.style.setProperty("--depth", `${depth}`);
    element.dataset["kind"] = kind;
    element.dataset["status"] = status?.type ?? "";
    element.dataset["problem"] = `${row.image?.type === "failed" || row.link?.type === "failed"}`;
    element.ariaLevel = `${depth + 1}`;
    element.ariaExpanded = open === undefined ? null : `${open}`;
    element.ariaSelected = `${isSelected}`;
    element.title = hintOf(row);
    this.#toggle.style.visibility = open === undefined ? "hidden" : "";
    this.#toggle.textContent = open === true ? "▾" : "▸";
    this.#toggle.ariaLabel = `${open === true ? "Close" : "Open"} ${name}`;
    this.#check.style.visibility = shown === "none" ? "hidden" : "";
    this.#check.checked = shown === "all" || shown === "some";
    this.#check.indeterminate = shown === "some";
    this.#check.ariaLabel = `Show ${name}`;
    this.#name.textContent = name;
    const saving = kind === "file" ? this.#actions.saving(row.layer) : undefined;
    this.#status.textContent = statusText(row, saving);
    this.#save.hidden = kind !== "file";
    this.#save.textContent = saving === undefined ? "⤓" : "■";
    const save = `${saving === undefined ? "Download" : "Cancel the download of"} ${name}`;
    this.#save.ariaLabel = save;
    this.#save.title = save;
    this.#remove.hidden = kind !== "file";
    this.#remove.ariaLabel = `${status?.type === "loading" ? "Cancel" : "Remove"} ${name}`;
  }
}

export class TreeView {
  readonly #container: HTMLElement;
  readonly #space = document.createElement("div");
  readonly #actions: TreeActions;
  readonly #onError: (error: unknown) => void;
  #rows = new Map<string, RowElement>();
  #selected: string | undefined;
  #isAsking = false;
  #askAgain = false;

  constructor(container: HTMLElement, actions: TreeActions, onError: (error: unknown) => void) {
    this.#container = container;
    this.#actions = actions;
    this.#onError = onError;
    this.#space.className = "space";
    this.#space.role = "presentation";
    container.append(this.#space);
    container.addEventListener("scroll", () => this.refresh(), { passive: true });
    new ResizeObserver(() => this.refresh()).observe(container);
  }

  set selected(node: KmlNodeRef | undefined) {
    this.#selected = node && keyOf(node);
    this.refresh();
  }

  /** Asks for the rows that can be seen. While it waits for an answer, it asks only once more. */
  refresh(): void {
    if (this.#isAsking) {
      this.#askAgain = true;
      return;
    }
    this.#isAsking = true;
    this.#ask()
      .catch(this.#onError)
      .finally(() => {
        this.#isAsking = false;
        if (this.#askAgain) {
          this.#askAgain = false;
          this.refresh();
        }
      });
  }

  async #ask(): Promise<void> {
    const { scrollTop, clientHeight } = this.#container;
    const offset = Math.max(0, Math.floor(scrollTop / ROW) - MORE);
    const limit = Math.ceil(clientHeight / ROW) + 2 * MORE;
    const { total, rows } = await this.#actions.rows(offset, limit);
    this.#space.style.height = `${total * ROW}px`;
    const before = this.#rows;
    this.#rows = new Map();
    for (const [index, row] of rows.entries()) {
      const key = keyOf(row);
      const element = before.get(key) ?? new RowElement(row, this.#actions);
      before.delete(key);
      element.update(row, offset + index, key === this.#selected);
      this.#rows.set(key, element);
      if (!element.element.isConnected) {
        this.#space.append(element.element);
      }
    }
    // What cannot be seen any more is forgotten, and asked for again when it is needed.
    for (const { element } of before.values()) {
      element.remove();
    }
  }
}
