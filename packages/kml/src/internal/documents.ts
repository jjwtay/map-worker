/** The documents of a file: the file itself, and one for each link that was loaded. */
import { type Archive, Archives } from "./archives.js";
import type { TreeNode } from "./tree-node.js";

/** What is known of a document, besides what is in it. */
export interface Part {
  /** What could not be read. */
  problems: number;
  missingStyles: number;
  /** How many shapes the file had before it, for the numbers of placemarks without a name. */
  readonly shapesBefore: number;
  /** The number of its archive, when it is one. */
  archive?: number;
}

export class Documents {
  readonly archives = new Archives();
  /** By the nodes that have what is in them. */
  readonly #parts = new Map<TreeNode, Part>();

  get(node: TreeNode): Part | undefined {
    return this.#parts.get(node);
  }

  set(node: TreeNode, part: Part, archive?: Archive): void {
    this.#parts.set(node, part);
    if (part.archive !== undefined && archive !== undefined) {
      this.archives.set(part.archive, archive);
    }
  }

  forget(node: TreeNode): void {
    const { archive } = this.#parts.get(node) ?? {};
    if (archive !== undefined) {
      this.archives.delete(archive);
    }
    this.#parts.delete(node);
  }

  /** What could not be read in all of them. */
  problems(): { readonly problems: number; readonly missingStyles: number } {
    let [problems, missingStyles] = [0, 0];
    for (const part of this.#parts.values()) {
      problems += part.problems;
      missingStyles += part.missingStyles;
    }
    return { problems, missingStyles };
  }
}
