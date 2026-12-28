/** The documents, folders and placemarks of a file, and which of them are shown. */
import type { KmlNode } from "../types.js";

export interface TreeNode {
  readonly id: number;
  readonly name: string;
  readonly kind: KmlNode["kind"];
  readonly parent: TreeNode | undefined;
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
}

type NewNode = Pick<TreeNode, "name" | "kind"> & {
  readonly container?: boolean;
  readonly open?: boolean;
  /** For a shape or a network link: whether it is shown. */
  readonly shown?: boolean;
  readonly isLink?: boolean;
};

const DRAWN: ReadonlySet<TreeNode["kind"]> = new Set(["area", "line", "point", "overlay"]);

function make(
  id: number,
  parent: TreeNode | undefined,
  { name, kind, container = false, open = false, shown = true, isLink = false }: NewNode,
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
  };
}

function shownOf({ shapes, shown, links, linksShown }: TreeNode): KmlNode["shown"] {
  const [all, now] = [shapes + links, shown + linksShown];
  return all === 0 ? "none" : now === 0 ? "off" : now === all ? "all" : "some";
}

/** The tree of one file. Its counts are kept up to date, so nobody has to go through all of it. */
export class KmlTree {
  readonly root: TreeNode;
  readonly #nodes: TreeNode[];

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
      for (let at: TreeNode | undefined = parent; at !== undefined; at = at.parent) {
        at.shapes += node.shapes;
        at.shown += node.shown;
        at.links += node.links;
        at.linksShown += node.linksShown;
      }
    }
    return node;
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

  /** Shows or hides all that is in a node. Gives the shapes and network links that have changed. */
  setShown(node: TreeNode, shown: boolean): readonly TreeNode[] {
    const changed: TreeNode[] = [];
    const before = { shown: node.shown, linksShown: node.linksShown };
    const visit = (at: TreeNode): void => {
      const [shapes, links] = shown ? [at.shapes, at.links] : [0, 0];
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

  /** The shapes in a node, or the node itself. */
  *shapesIn(node: TreeNode): Generator<TreeNode, void, undefined> {
    if (node.children === undefined) {
      if (node.shapes > 0) {
        yield node;
      }
      return;
    }
    for (const child of node.children) {
      yield* this.shapesIn(child);
    }
  }
}
