/** The files that somebody chooses, or drops on the map. */
export interface FileInputs {
  /** Where files can be dropped. It has the class `dropping` while they are over it. */
  readonly target: HTMLElement;
  /** Opens the choice of files. */
  readonly button: HTMLButtonElement;
  readonly input: HTMLInputElement;
}

function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") === true;
}

function onDrop(target: HTMLElement, onFiles: (files: readonly File[]) => void): void {
  target.addEventListener("dragover", (event) => {
    if (hasFiles(event)) {
      event.preventDefault();
      target.classList.add("dropping");
    }
  });
  target.addEventListener("dragleave", (event) => {
    // It also comes when the pointer goes on to something inside of the target.
    if (!(event.relatedTarget instanceof Node && target.contains(event.relatedTarget))) {
      target.classList.remove("dropping");
    }
  });
  target.addEventListener("drop", (event) => {
    if (hasFiles(event)) {
      event.preventDefault();
      target.classList.remove("dropping");
      onFiles([...(event.dataTransfer?.files ?? [])]);
    }
  });
  // A file that misses the map would otherwise open in place of the page.
  for (const type of ["dragover", "drop"] as const) {
    window.addEventListener(type, (event) => {
      if (hasFiles(event)) {
        event.preventDefault();
      }
    });
  }
}

/** Takes files that are chosen or dropped. */
export function takeFiles(
  { target, button, input }: FileInputs,
  onFiles: (files: readonly File[]) => void,
): void {
  onDrop(target, onFiles);
  button.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    onFiles([...(input.files ?? [])]);
    // So that the same files can be chosen again.
    input.value = "";
  });
}

export interface NamedFile {
  readonly id: string;
  readonly data: File;
}

/**
 * Gives each file a name that no other has, since files of two folders can have the same.
 *
 * @param taken - The names that are there already.
 */
export function withNames(files: readonly File[], taken: Iterable<string>): readonly NamedFile[] {
  const all = new Set(taken);
  return files.map((data) => {
    let id = data.name;
    for (let number = 2; all.has(id); number += 1) {
      id = `${data.name} (${number})`;
    }
    all.add(id);
    return { id, data };
  });
}
