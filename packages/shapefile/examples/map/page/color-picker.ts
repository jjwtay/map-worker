/** The choice of a set of colors. */
import type { ColorSet } from "./countries.js";

export interface ColorPicker {
  readonly element: HTMLLabelElement;
  /** Adds more to choose from, and chooses the first of them. */
  readonly add: (sets: readonly ColorSet[]) => void;
}

/** Makes a list to choose from. The first set is chosen. */
export function colorPicker(
  sets: readonly ColorSet[],
  onChoice: (name: string) => void,
): ColorPicker {
  const [element, select] = [document.createElement("label"), document.createElement("select")];
  const append = (more: readonly ColorSet[]): void =>
    select.append(...more.map(({ name, title }) => new Option(title, name)));
  element.className = "colors";
  append(sets);
  select.addEventListener("change", () => onChoice(select.value));
  element.append("Colors ", select);
  return {
    element,
    add: (more) => {
      append(more);
      const [first] = more;
      if (first !== undefined) {
        select.value = first.name;
        onChoice(first.name);
      }
    },
  };
}
