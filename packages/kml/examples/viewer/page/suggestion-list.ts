import type { Saves } from "./saves.js";
import { progressText, sizeText, sourceOf, type Suggestion } from "./suggestions.js";

/** Such as `48 MB · 37,588 polygons`. */
function factsOf({ bytes, unpacked, content }: Suggestion): string {
  const size =
    unpacked === undefined
      ? sizeText(bytes)
      : `${sizeText(bytes)} (${sizeText(unpacked)} unpacked)`;
  return `${size} · ${content}`;
}

export function listSuggestions(
  list: HTMLElement,
  suggestions: readonly Suggestion[],
  saves: Saves,
  onChoose: (suggestion: Suggestion) => void,
): void {
  for (const suggestion of suggestions) {
    const { name, about, credit } = suggestion;
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const title = document.createElement("b");
    title.textContent = name;
    const facts = document.createElement("span");
    facts.className = "facts";
    facts.textContent = factsOf(suggestion);
    const text = document.createElement("small");
    text.textContent = about;
    button.append(title, facts, text);
    button.addEventListener("click", () => onChoose(suggestion));
    const link = document.createElement("a");
    link.href = credit.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.textContent = credit.text;
    const save = document.createElement("button");
    save.type = "button";
    save.className = "save";
    const saving = `suggestion/${suggestion.url}`;
    const update = (): void => {
      const progress = saves.get(saving);
      save.textContent =
        progress === undefined
          ? "Download"
          : `${progressText(progress, suggestion.bytes)} · Cancel`;
      save.ariaLabel = `${progress === undefined ? "Download" : "Cancel the download of"} ${name}`;
    };
    update();
    saves.onChange(update);
    save.addEventListener("click", () => saves.toggle(saving, sourceOf(suggestion)));
    const foot = document.createElement("div");
    foot.className = "foot";
    foot.append(link, save);
    item.append(button, foot);
    list.append(item);
  }
}
