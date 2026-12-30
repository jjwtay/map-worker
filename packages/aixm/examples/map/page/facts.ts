/** What the page says of features. */
import { element } from "../../../../../examples/shared/page/index.js";

/** Of `getFeatureInfo` and of WFS. */
export interface Feature {
  readonly id: string;
  readonly properties: Readonly<Record<string, unknown>>;
}

export const dateText = (date: Date): string =>
  `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** `operationalStatus` as `operational status`. */
const words = (name: string): string =>
  name.replaceAll(/(?<=[a-z])[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

/** What a file adds for its own use is no news for people. */
const changesOf = (changes: unknown): string =>
  typeof changes === "string"
    ? changes
        .split(", ")
        .filter((name) => name !== "extension")
        .map(words)
        .join(", ")
    : "";

/** What is temporary, for people. */
function changeText({ isChanged, changedBy, changes, validTo }: Feature["properties"]): string {
  const until = typeof validTo === "string" ? ` until ${dateText(new Date(validTo))}` : "";
  if (isChanged === true) {
    return `Changed${until}: ${changesOf(changes)}`;
  }
  if (typeof changedBy === "string") {
    return "What it belongs to has changed";
  }
  return until === "" ? "" : `Like this${until}`;
}

function rowOf({ properties }: Feature): HTMLLIElement {
  const { label, name, file, lower, upper } = properties;
  const title = String(label);
  const lines = [
    typeof name === "string" && !title.includes(name) && name,
    // Most labels have the limits already.
    typeof upper === "string" &&
      !title.includes(" to ") &&
      `${typeof lower === "string" ? lower : "?"} to ${upper}`,
    `From ${String(file)}`,
  ].filter((line) => typeof line === "string");
  const changed = changeText(properties);
  return element(
    "li",
    {},
    element("strong", {}, title),
    ...lines.map((line) => element("small", {}, line)),
    ...(changed === "" ? [] : [element("small", { className: "changed" }, changed)]),
  );
}

/** One of each feature, which can have several geometries. */
const single = (features: readonly Feature[]): readonly Feature[] => [
  ...new Map(features.map((one) => [one.properties["identifier"] ?? one.id, one])).values(),
];

/** Shows features, or a text when there are none. */
export function showFeatures(
  target: HTMLElement,
  features: readonly Feature[],
  otherwise: string,
): void {
  target.replaceChildren(
    features.length === 0
      ? element("p", { className: "hint" }, otherwise)
      : element("ul", { className: "facts" }, ...single(features).map(rowOf)),
  );
}
