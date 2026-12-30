/** Finds the nodes of a document that were in it before, when it is loaded again. */
import { isOn, type TreeNode } from "./tree-node.js";

export interface Match {
  /** The node from before, for each new one that is the same. */
  readonly before: ReadonlyMap<TreeNode, TreeNode>;
  /** Those of them that are links to the same file as before, so that what is in them can stay. */
  readonly kept: readonly { readonly now: TreeNode; readonly before: TreeNode }[];
  /** All nodes that were in it, but for those that are kept and what is in them. */
  readonly old: readonly TreeNode[];
}

/**
 * Compares two versions of a document. Nodes are the same when they have the same name and are in
 * the same folder. Those that share a name there are the same in their order.
 *
 * @param isSame - Whether two links lead to the same file, or `undefined` when only one is a link.
 */
export function match(
  before: TreeNode,
  now: TreeNode,
  isSame: (before: TreeNode, now: TreeNode) => boolean | undefined,
): Match {
  const found = new Map<TreeNode, TreeNode>();
  const kept: { now: TreeNode; before: TreeNode }[] = [];
  const compare = (old: TreeNode, fresh: TreeNode): void => {
    found.set(fresh, old);
    const byName = new Map<string, TreeNode[]>();
    for (const child of (old.children ?? []).toReversed()) {
      const key = `${child.kind} ${child.name}`;
      const same = byName.get(key) ?? [];
      same.push(child);
      byName.set(key, same);
    }
    for (const child of fresh.children ?? []) {
      const same = byName.get(`${child.kind} ${child.name}`)?.pop();
      const isLink = same && isSame(same, child);
      if (same !== undefined && isLink === true) {
        kept.push({ now: child, before: same });
      } else if (same !== undefined && isLink === undefined) {
        compare(same, child);
      }
    }
  };
  compare(before, now);
  const stays = new Set(kept.map(({ before: node }) => node));
  const old: TreeNode[] = [];
  const visit = (node: TreeNode): void => {
    for (const child of node.children ?? []) {
      if (!stays.has(child)) {
        old.push(child);
        visit(child);
      }
    }
  };
  visit(before);
  return { before: found, kept, old };
}

/**
 * Shows and hides what is in a new node as it was before. What is new is shown as its file says.
 *
 * @param setShown - Shows or hides all that is in a node.
 */
export function showAsBefore(
  now: TreeNode,
  { before }: Pick<Match, "before">,
  setShown: (node: TreeNode, shown: boolean) => void,
): void {
  const old = before.get(now);
  if (old === undefined) {
    return;
  }
  if (!isOn(old)) {
    setShown(now, false);
  } else if (now.children === undefined) {
    setShown(now, true);
  } else {
    for (const child of now.children) {
      showAsBefore(child, { before }, setShown);
    }
  }
}
