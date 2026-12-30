/** A document, folder or placemark of a file. */
import type { KmlNode } from "../types.js";
import type { Region } from "./region.js";

export interface TreeNode {
  /** It is another one when the node takes the place of one from before. */
  id: number;
  readonly name: string;
  readonly kind: KmlNode["kind"];
  parent: TreeNode | undefined;
  /** Not there for what cannot have any. */
  readonly children: TreeNode[] | undefined;
  /** Whether the file says that it is open. */
  readonly open: boolean;
  /** How many shapes it has, itself or in it. */
  shapes: number;
  /** How many of them are shown. */
  shown: number;
  /** How many network links it has, itself or in it, that are not loaded. They can be shown too. */
  links: number;
  linksShown: number;
  /** For a network link that is not loaded: whether it is shown. */
  link: { isShown: boolean } | undefined;
  /** Whether it was shown when that was last chosen. It only says something when nothing is in it. */
  wasShown: boolean;
  /** Whether it is a network link, loaded or not. */
  readonly isLink: boolean;
  /** Its own region. What is in it has the same, unless it has another one. */
  region: Region | undefined;
  /** For a file or a network link: the region of the document that is in it. */
  documentRegion: Region | undefined;
}

export type NewNode = Pick<TreeNode, "name" | "kind"> & {
  readonly container?: boolean;
  readonly open?: boolean;
  /** For a shape or a network link: whether it is shown. */
  readonly shown?: boolean;
  readonly isLink?: boolean;
  readonly region?: Region | undefined;
};

const DRAWN: ReadonlySet<TreeNode["kind"]> = new Set(["area", "line", "point", "overlay"]);

/** Makes a node, without adding it to those that it is in. */
export function make(
  id: number,
  parent: TreeNode | undefined,
  { name, kind, container = false, open = false, shown = true, isLink = false, region }: NewNode,
): TreeNode {
  const shapes = DRAWN.has(kind) ? 1 : 0;
  return {
    id,
    name,
    kind,
    parent,
    children: container ? [] : undefined,
    open,
    shapes,
    shown: shown ? shapes : 0,
    links: isLink ? 1 : 0,
    linksShown: isLink && shown ? 1 : 0,
    link: isLink ? { isShown: shown } : undefined,
    wasShown: shown,
    isLink,
    region,
    documentRegion: undefined,
  };
}

/** Whether something in a node is shown. One with nothing in it is on until it is hidden. */
export function isOn({ shapes, shown, links, linksShown, link, wasShown }: TreeNode): boolean {
  return link?.isShown ?? (shapes + links === 0 ? wasShown : shown + linksShown > 0);
}

/** The same for the page, which also hears of a node of which only a part is shown. */
export function shownOf({ shapes, shown, links, linksShown }: TreeNode): KmlNode["shown"] {
  const [all, now] = [shapes + links, shown + linksShown];
  return all === 0 ? "none" : now === 0 ? "off" : now === all ? "all" : "some";
}

/** A node, and all that is in it. */
export function* allIn(node: TreeNode): Generator<TreeNode, void, undefined> {
  yield node;
  for (const child of node.children ?? []) {
    yield* allIn(child);
  }
}
