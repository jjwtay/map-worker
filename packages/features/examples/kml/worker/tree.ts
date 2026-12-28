/** The documents, folders and placemarks of a file, and which of them are open and shown. */
import type { TreeRow } from "../contract.js";

export interface TreeNode {
  readonly id: number;
  readonly name: string;
  readonly kind: TreeRow["kind"];
  readonly parent: TreeNode | undefined;
  /** Not there for what cannot have any. */
  readonly children: TreeNode[] | undefined;
  open: boolean;
  /** How many rows are under it when it is open. */
  rows: number;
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
    rows: 0,
    shapes,
    shown: shown ? shapes : 0,
  };
}

/** The row itself, and those under it. */
const rowsOf = (node: TreeNode): number => 1 + (node.open ? node.rows : 0);

/** Adds rows to `node`, and to all around it in which they can be seen. */
function addRows(node: TreeNode, count: number): void {
  let at: TreeNode | undefined = node;
  while (at !== undefined) {
    at.rows += count;
    at = at.open ? at.parent : undefined;
  }
}

function shownOf({ shapes, shown }: TreeNode): TreeRow["shown"] {
  return shapes === 0 ? "none" : shown === 0 ? "off" : shown === shapes ? "all" : "some";
}

/** The tree of one file. Its counts are kept up to date, so rows are found without going through all. */
export class KmlTree {
  readonly root: TreeNode;
  readonly #nodes: TreeNode[];

  constructor(name: string) {
    this.root = make(0, undefined, { name, kind: "file", container: true, open: true });
    this.#nodes = [this.root];
  }

  /** How many rows there are now, with that of the file. */
  get rows(): number {
    return rowsOf(this.root);
  }

  /** How many nodes there are. It is also the id of the next one. */
  get size(): number {
    return this.#nodes.length;
  }

  get(id: number): TreeNode | undefined {
    return this.#nodes[id];
  }

  add(parent: TreeNode, fresh: NewNode): TreeNode {
    const node = make(this.#nodes.length, parent, fresh);
    this.#nodes.push(node);
    parent.children?.push(node);
    addRows(parent, 1);
    if (node.shapes > 0) {
      for (let at: TreeNode | undefined = parent; at !== undefined; at = at.parent) {
        at.shapes += node.shapes;
        at.shown += node.shown;
      }
    }
    return node;
  }

  setOpen(node: TreeNode, open: boolean): void {
    if (node.children !== undefined && node.open !== open) {
      node.open = open;
      if (node.parent !== undefined) {
        addRows(node.parent, open ? node.rows : -node.rows);
      }
    }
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

  /** Some of the rows that can be seen now, from the top. */
  slice(offset: number, limit: number): readonly Omit<TreeRow, "file">[] {
    const rows: Omit<TreeRow, "file">[] = [];
    let skip = offset;
    const visit = (node: TreeNode, depth: number): void => {
      const count = rowsOf(node);
      if (skip >= count) {
        skip -= count;
        return;
      }
      if (skip > 0) {
        skip -= 1;
      } else {
        const { id, name, kind, children = [], open, shapes } = node;
        rows.push({
          node: id,
          depth,
          name,
          kind,
          shown: shownOf(node),
          ...(children.length > 0 && { open, shapes }),
        });
      }
      if (node.open) {
        for (const child of node.children ?? []) {
          if (rows.length >= limit) {
            return;
          }
          visit(child, depth + 1);
        }
      }
    };
    if (limit > 0) {
      visit(this.root, 0);
    }
    return rows;
  }
}
