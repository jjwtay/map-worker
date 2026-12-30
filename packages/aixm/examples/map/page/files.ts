/** The files, which can be hidden. */
import type { AixmFileStatus } from "@map-worker/aixm";

import { element } from "../../../../../examples/shared/page/index.js";

export interface FileActions {
  readonly onShow: (file: string, isShown: boolean) => void;
  readonly onRemove: (file: string) => void;
}

const megabytes = (bytes: number): string => `${(bytes / 1e6).toFixed(1)} MB`;

export function statusText({ file, status }: AixmFileStatus): string {
  switch (status.type) {
    case "loading":
      return `${file}: loading, ${megabytes(status.bytes)}…`;
    case "loaded": {
      const { features, milliseconds, problems } = status;
      const unread = problems === 0 ? "" : `, ${problems} not readable`;
      return `${file}: ${features} features in ${(milliseconds / 1000).toFixed(1)} s${unread}`;
    }
    case "failed":
      return `${file}: ${status.message}`;
  }
}

export function showFiles(
  target: HTMLElement,
  files: readonly AixmFileStatus[],
  { onShow, onRemove }: FileActions,
): void {
  const rows = files.map((one) => {
    const { file, shown } = one;
    const box = element("input", { type: "checkbox", checked: shown });
    box.addEventListener("change", () => onShow(file, box.checked));
    const remove = element("button", { type: "button", onclick: () => onRemove(file) }, "Remove");
    remove.setAttribute("aria-label", `Remove ${file}`);
    const text = element("span", {}, statusText(one));
    return element("div", { className: "file" }, element("label", {}, box, text), remove);
  });
  target.replaceChildren(...rows);
}
