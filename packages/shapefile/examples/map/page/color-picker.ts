/** The choice of a set of colors. */
import type { ColorSet } from "./countries.js";

/** Makes a list to choose from. The first set is chosen. */
export function colorPicker(
  sets: readonly ColorSet[],
  onChoice: (name: string) => void,
): HTMLLabelElement {
  const [label, select] = [document.createElement("label"), document.createElement("select")];
  label.className = "colors";
  select.append(...sets.map(({ name, title }) => new Option(title, name)));
  select.addEventListener("change", () => onChoice(select.value));
  label.append("Colors ", select);
  return label;
}
