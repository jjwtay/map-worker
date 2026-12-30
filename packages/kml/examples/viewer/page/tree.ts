/**
 * The rows of the tree: which nodes are open, and how many rows that makes. The nodes themselves
 * stay in the worker, and are only asked for when their rows can be seen.
 */
import type { KmlNode, KmlNodeRef, KmlNodes, KmlStatus } from "@map-worker/kml";

/** One row of the tree, as it is shown now. */
export interface TreeRow extends Omit<KmlNode, "open"> {
  readonly layer: string;
  readonly depth: number;
  /** Whether it is open. Not there when it has nothing in it. */
  readonly open?: boolean;
  /** How the loading goes, for the row of a file. */
  readonly status?: KmlStatus;
}

export type AskForNodes = (
  from: KmlNodeRef & { offset: number; limit: number },
) => Promise<KmlNodes>;

/** A node that is open. */
interface Open {
  readonly node: number;
  readonly depth: number;
  /** How many children it has, as far as is known. */
  count: number;
  /** Those of its children that are open, by their place. */
  readonly open: Map<number, Open>;
}

interface TreeFile {
  readonly name: string;
  readonly root: Open;
  status: KmlStatus;
  isOpen: boolean;
  /** Whether there can be something else in what is open than is known. */
  isOld: boolean;
  /** What was opened or closed, and what is open since the file says so. */
  readonly chosen: Map<number, boolean>;
}

/** The part of the rows that is still wanted. */
interface Wanted {
  skip: number;
  limit: number;
  readonly rows: TreeRow[];
}

const rowsIn = ({ count, open }: Open): number =>
  [...open.values()].reduce((sum, one) => sum + rowsIn(one), count);

const rowsOf = ({ root, isOpen }: TreeFile): number => 1 + (isOpen ? rowsIn(root) : 0);

export class Tree {
  readonly #ask: AskForNodes;
  /** The last file is on top of the map, so it is at the top of the tree. */
  #files: readonly TreeFile[] = [];

  constructor(ask: AskForNodes) {
    this.#ask = ask;
  }

  add(name: string): void {
    const root = { node: 0, depth: 0, count: 0, open: new Map() };
    const status = { type: "loading", bytes: 0 } as const;
    this.#files = [
      { name, root, status, isOpen: true, isOld: false, chosen: new Map() },
      ...this.#files,
    ];
  }

  remove(name: string): void {
    this.#files = this.#files.filter((file) => file.name !== name);
  }

  setStatus(name: string, status: KmlStatus): void {
    const file = this.#files.find((one) => one.name === name);
    if (file !== undefined) {
      file.status = status;
    }
  }

  /** A link of a file was loaded or refreshed, so there can be something else in it. */
  linksChanged(name: string): void {
    const file = this.#files.find((one) => one.name === name);
    if (file !== undefined) {
      file.isOld = true;
    }
  }

  setOpen({ layer: name, node }: KmlNodeRef, isOpen: boolean): void {
    const file = this.#files.find((one) => one.name === name);
    if (node === 0 && file !== undefined) {
      file.isOpen = isOpen;
    } else {
      file?.chosen.set(node, isOpen);
    }
  }

  /** Some of the rows, from the top, and how many there are. */
  async rows(
    offset: number,
    limit: number,
  ): Promise<{ readonly total: number; readonly rows: readonly TreeRow[] }> {
    const files = this.#files;
    for (;;) {
      const wanted: Wanted = { skip: offset, limit, rows: [] };
      let isRight = true;
      try {
        for (const file of files) {
          isRight = (await this.#file(file, wanted)) && isRight;
        }
      } catch (error) {
        // A refresh can take nodes away while they are asked for.
        if (!files.some(({ isOld }) => isOld)) {
          throw error;
        }
        isRight = false;
      }
      // What was just seen for the first time can be open, or have more in it than was known.
      if (isRight) {
        return { total: files.reduce((sum, file) => sum + rowsOf(file), 0), rows: wanted.rows };
      }
    }
  }

  /** Takes the rows of a file, and says whether nothing new was found about what is open. */
  async #file(file: TreeFile, wanted: Wanted): Promise<boolean> {
    const { name, root, status, isOpen } = file;
    const isFirst = wanted.skip === 0 && wanted.limit > 0;
    const { isOld } = file;
    if (status.type === "loading" || root.count === 0 || isOld) {
      file.isOld = false;
      await this.#count(name, root, isOld);
    }
    if (isFirst) {
      const { parent } = await this.#ask({ layer: name, node: 0, offset: 0, limit: 0 });
      wanted.rows.push({ ...rowOf(parent, name, 0, isOpen), status });
      wanted.limit -= 1;
    } else {
      wanted.skip = Math.max(0, wanted.skip - 1);
    }
    return !isOpen || this.#children(file, root, wanted);
  }

  /**
   * While a file is loading, there is always more in what is open.
   *
   * @param canMove - Whether what is open can have another place now, or be gone.
   */
  async #count(layer: string, open: Open, canMove: boolean): Promise<void> {
    const { parent } = await this.#ask({ layer, node: open.node, offset: 0, limit: 0 });
    open.count = parent.children;
    if (canMove && open.open.size > 0) {
      await this.#findMoved(layer, open);
    }
    await Promise.all([...open.open.values()].map(async (one) => this.#count(layer, one, canMove)));
  }

  /** Finds the places of what is open in a node. */
  async #findMoved(layer: string, open: Open): Promise<void> {
    const at = async (offset: number, limit: number): Promise<readonly KmlNode[]> =>
      (await this.#ask({ layer, node: open.node, offset, limit })).nodes;
    const same = await Promise.all(
      [...open.open].map(async ([index, { node }]) => (await at(index, 1))[0]?.node === node),
    );
    if (same.every(Boolean)) {
      return;
    }
    const byNode = new Map([...open.open.values()].map((one) => [one.node, one]));
    open.open.clear();
    for (const [index, { node }] of (await at(0, open.count)).entries()) {
      const one = byNode.get(node);
      if (one !== undefined) {
        open.open.set(index, one);
      }
    }
  }

  async #children(file: TreeFile, parent: Open, wanted: Wanted): Promise<boolean> {
    let [at, isRight] = [0, true];
    const take = async (end: number): Promise<void> => {
      const start = at + wanted.skip;
      if (start >= end || wanted.limit === 0) {
        wanted.skip = Math.max(0, start - end);
        at = end;
        return;
      }
      const limit = Math.min(end - start, wanted.limit);
      const ref = { layer: file.name, node: parent.node };
      const { nodes } = await this.#ask({ ...ref, offset: start, limit });
      for (const [index, node] of nodes.entries()) {
        const isOpen = this.#isOpen(file, parent, node);
        if (isOpen !== parent.open.has(start + index)) {
          isRight = false;
          if (isOpen) {
            const { node: id, children: count } = node;
            parent.open.set(start + index, {
              node: id,
              depth: parent.depth + 1,
              count,
              open: new Map(),
            });
          } else {
            parent.open.delete(start + index);
          }
        }
        wanted.rows.push(rowOf(node, file.name, parent.depth + 1, isOpen));
      }
      wanted.limit -= limit;
      wanted.skip = 0;
      at = end;
    };
    for (const [index, open] of [...parent.open].toSorted(([a], [b]) => a - b)) {
      await take(index + 1);
      isRight = (await this.#children(file, open, wanted)) && isRight;
    }
    await take(parent.count);
    return isRight;
  }

  /** A folder is open at first when the file says so, or when there is nothing beside it. */
  #isOpen({ chosen, status }: TreeFile, parent: Open, { node, children, open }: KmlNode): boolean {
    const isAlone = status.type === "loaded" && parent.node === 0 && parent.count === 1;
    return children > 0 && (chosen.get(node) ?? (open || isAlone));
  }
}

function rowOf(
  { open: _open, ...node }: KmlNode,
  layer: string,
  depth: number,
  isOpen: boolean,
): TreeRow {
  return { layer, depth, ...node, ...(node.children > 0 && { open: isOpen }) };
}
