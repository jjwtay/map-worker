/** The tracks and routes of all files, with their numbers. */
import type { WfsFeature } from "@map-worker/wfs";

import { element } from "../../../../../examples/shared/page/index.js";
import { dateOf, duration, kilometers, meters } from "./format.js";

export interface TrackActions {
  readonly onChoose: (track: WfsFeature) => void;
  /** Gets the `id` of a file. */
  readonly onRemove: (file: string) => void;
}

export function titleOf({ properties: { name, file } }: WfsFeature): string {
  return String(name ?? file);
}

function numbersOf({ properties }: WfsFeature): string {
  const { kind, start, distance, gain, movingDuration } = properties;
  return [
    kind === "route" ? "Route" : typeof start === "string" ? dateOf(start) : "",
    typeof distance === "number" ? kilometers(distance) : "",
    typeof gain === "number" ? `${meters(gain)} up` : "",
    typeof movingDuration === "number" && movingDuration > 0 ? duration(movingDuration) : "",
  ]
    .filter((text) => text !== "")
    .join(" · ");
}

export function showTracks(
  list: HTMLElement,
  tracks: readonly WfsFeature[],
  chosen: string | undefined,
  { onChoose, onRemove }: TrackActions,
): void {
  const rows = tracks.map((track) => {
    const file = String(track.properties["file"]);
    const choose = element(
      "button",
      { type: "button", className: "track", onclick: () => onChoose(track) },
      element("strong", {}, titleOf(track)),
      element("small", {}, numbersOf(track)),
    );
    choose.setAttribute("aria-pressed", String(track.id === chosen));
    const remove = element(
      "button",
      { type: "button", title: `Remove the file ${file}`, onclick: () => onRemove(file) },
      "Remove",
    );
    remove.setAttribute("aria-label", `Remove the file ${file}`);
    return element("li", {}, choose, remove);
  });
  list.replaceChildren(...rows);
}
