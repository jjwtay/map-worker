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
}

type NewNode = Pick<TreeNode, "name" | "kind"> & {
  readonly container?: boolean;
  readonly open?: boolean;
  /** For a shape: whether it is shown. */
  readonly shown?: boolean;
};

const DRAWN: ReadonlySet<TreeNode["kind"]> = new Set(["area", "line", "point", "overlay"]);

function make(
  id: number,
  parent: TreeNode | undefined,
  { name, kind, container = false, open = false, shown = true }: NewNode,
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
  };
}

function shownOf({ shapes, shown }: TreeNode): KmlNode["shown"] {
  return shapes === 0 ? "none" : shown === 0 ? "off" : shown === shapes ? "all" : "some";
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
    if (node.shapes > 0) {
      for (let at: TreeNode | undefined = parent; at !== undefined; at = at.parent) {
        at.shapes += node.shapes;
        at.shown += node.shown;
      }
    }
    return node;
  }

  /** Shows or hides all that is in a node. Gives the shapes that have changed. */
  setShown(node: TreeNode, shown: boolean): readonly TreeNode[] {
    const changed: TreeNode[] = [];
    const before = node.shown;
    const visit = (at: TreeNode): void => {
      const target = shown ? at.shapes : 0;
      if (at.shown !== target) {
        at.shown = target;
        if (at.children === undefined) {
          changed.push(at);
        }
        at.children?.forEach(visit);
      }
    };
    visit(node);
    for (let at = node.parent; at !== undefined; at = at.parent) {
      at.shown += node.shown - before;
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
