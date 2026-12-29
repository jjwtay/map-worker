function hasFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") === true;
}

/** Takes files that are dropped on an element, which has the class `dropping` while they are over it. */
export function onDrop(target: HTMLElement, onFiles: (files: Iterable<File>) => void): void {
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
      onFiles(event.dataTransfer?.files ?? []);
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
