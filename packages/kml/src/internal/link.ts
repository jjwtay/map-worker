/** A network link of a file, and how far it is. */
import type { KmlNode } from "../types.js";
import type { Origin } from "./origin.js";
import type { Control, Refresh } from "./refresh-times.js";
import type { TreeNode } from "./tree-node.js";

export type LinkState = NonNullable<KmlNode["link"]>;

/** A link as it is in its document. */
export interface NewLink {
  readonly href: string;
  /** The document that has the link. */
  readonly origin: Origin;
  readonly refresh: Refresh | undefined;
}

export interface Link {
  readonly node: TreeNode;
  from: NewLink;
  state: LinkState;
  control: Control;
  /** Whether it is to be loaded once more, as soon as it is shown. */
  isDue: boolean;
  /** Whether it is loading, or waits for others that are. */
  isBusy: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** For one with a region: when an image last had it, in milliseconds since 1970. */
  used: number;
  /** The same for an image that somebody has asked for, and not one that is drawn ahead. */
  seen: number;
  readonly stopping: AbortController;
}

export const newLink = (node: TreeNode, from: NewLink): Link => ({
  node,
  from,
  state: { type: "waiting" },
  control: {},
  isDue: true,
  isBusy: false,
  timer: undefined,
  used: 0,
  seen: 0,
  stopping: new AbortController(),
});

export const addressOf = ({ href, origin }: NewLink): string => origin.resolve(href);

/** Whether two links lead to the same file. */
export function isSame(a: NewLink, b: NewLink): boolean {
  return addressOf(a) === addressOf(b);
}
