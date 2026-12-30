/** The documents, folders and placemarks of a file, and which of them are shown. */
import type { KmlNode } from "../types.js";
import { type Match, showAsBefore } from "./tree-match.js";
import { isOn, make, type NewNode, shownOf, type TreeNode } from "./tree-node.js";

/** The tree of one file. Its counts are kept up to date, so nobody has to go through all of it. */
export class KmlTree {
  readonly root: TreeNode;
  /** By their ids. Those that are gone leave their place empty, so that no id is used again. */
  readonly #nodes: (TreeNode | undefined)[];

  constructor(name: string) {
    this.root = make(0, undefined, { name, kind: "file", container: true, open: true });
    this.#nodes = [this.root];
  }

  /** How many nodes there are. It is also the id of the next one. */
  get size(): number {
    return this.#nodes.length;
  }

  /** What there is to say of a node, without what is in it. */
  static describe(node: TreeNode): KmlNode {
    const { id, name, kind, children = [], shapes, open } = node;
    return { node: id, name, kind, shown: shownOf(node), children: children.length, shapes, open };
  }

  get(id: number): TreeNode | undefined {
    return this.#nodes[id];
  }

  add(parent: TreeNode, fresh: NewNode): TreeNode {
    const node = make(this.#nodes.length, parent, fresh);
    this.#nodes.push(node);
    parent.children?.push(node);
    if (node.shapes > 0 || node.links > 0) {
      KmlTree.#count(parent, node);
    }
    return node;
  }

  /** A place for the new version of what is in a node. It is not in the tree until `replace`. */
  static draft(name: string): TreeNode {
    return make(-1, undefined, { name, kind: "folder", container: true });
  }

  /** Puts what is in a draft into a node, instead of what was there. */
  replace(node: TreeNode, draft: TreeNode, { before, kept, old }: Match): void {
    showAsBefore(draft, { before }, (now, shown) => this.setShown(now, shown));
    for (const { now, before: link } of kept) {
      this.#nodes[now.id] = undefined;
      const { parent } = now;
      const siblings = parent?.children;
      siblings?.splice(siblings.indexOf(now), 1, link);
      link.parent = parent;
      link.region = now.region;
      KmlTree.#count(parent, link, now);
    }
    this.forget(old);
    for (const [now, { id }] of before) {
      if (now !== draft) {
        this.#nodes[now.id] = undefined;
        now.id = id;
        this.#nodes[id] = now;
      }
    }
    KmlTree.linkLoaded(node);
    node.documentRegion = draft.documentRegion;
    KmlTree.#count(node, draft, { ...node });
    if (node.children !== undefined) {
      node.children.length = 0;
      for (const child of draft.children ?? []) {
        child.parent = node;
        node.children.push(child);
      }
    }
  }

  /** Nodes that are not in the tree any more, or were only in a draft. */
  forget(nodes: Iterable<TreeNode>): void {
    for (const { id } of nodes) {
      this.#nodes[id] = undefined;
    }
  }

  /** Counts `now` instead of `before` in a node, and in those that it is in. */
  static #count(parent: TreeNode | undefined, now: TreeNode, before?: TreeNode): void {
    for (let at = parent; at !== undefined; at = at.parent) {
      at.shapes += now.shapes - (before?.shapes ?? 0);
      at.shown += now.shown - (before?.shown ?? 0);
      at.links += now.links - (before?.links ?? 0);
      at.linksShown += now.linksShown - (before?.linksShown ?? 0);
    }
  }

  /** A network link is loaded, so from now on only what is in it counts. */
  static linkLoaded(node: TreeNode): void {
    const { link } = node;
    if (link === undefined) {
      return;
    }
    node.link = undefined;
    for (let at: TreeNode | undefined = node; at !== undefined; at = at.parent) {
      at.links -= 1;
      at.linksShown -= link.isShown ? 1 : 0;
    }
  }

  /** Takes away all that is in a network link, which is then as before it was loaded. */
  static unload(node: TreeNode): void {
    const before = { ...node };
    const isShown = isOn(node);
    if (node.children !== undefined) {
      node.children.length = 0;
    }
    [node.shapes, node.shown, node.links, node.linksShown] = [0, 0, 1, isShown ? 1 : 0];
    node.link = { isShown };
    node.documentRegion = undefined;
    KmlTree.#count(node.parent, node, before);
  }

  /** Shows or hides all that is in a node. Gives the shapes and network links that have changed. */
  setShown(node: TreeNode, shown: boolean): readonly TreeNode[] {
    const changed: TreeNode[] = [];
    const before = { shown: node.shown, linksShown: node.linksShown };
    const visit = (at: TreeNode): void => {
      const [shapes, links] = shown ? [at.shapes, at.links] : [0, 0];
      at.wasShown = shown;
      if (at.shown !== shapes || at.linksShown !== links) {
        [at.shown, at.linksShown] = [shapes, links];
        const isLink = at.link !== undefined && at.link.isShown !== shown;
        if (at.link !== undefined) {
          at.link.isShown = shown;
        }
        if (at.children === undefined || isLink) {
          changed.push(at);
        }
        at.children?.forEach(visit);
      }
    };
    visit(node);
    for (let at = node.parent; at !== undefined; at = at.parent) {
      at.shown += node.shown - before.shown;
      at.linksShown += node.linksShown - before.linksShown;
    }
    return changed;
  }
}
