/** Where a document that is read goes: into the file at once, or first into a draft. */
import type { Archive } from "./archives.js";
import type { Part } from "./documents.js";
import type { FileContent, InsertedFeature } from "./file-content.js";
import type { NewLink } from "./link.js";
import type { Overlay } from "./overlay.js";
import type { TreeNode } from "./tree-node.js";
import { KmlTree } from "./tree.js";

export interface DocumentTarget {
  /** What its features are put into. */
  readonly root: TreeNode;
  readonly part: Part;
  /** Whether the file has another version of it. */
  readonly isAgain: boolean;
  /** How many shapes there are before the next one, for the number of one without a name. */
  readonly shapesBefore: () => number;
  /** It turned out to be in an archive. Gives the number of that. */
  readonly archive: (archive: Archive) => number;
  readonly overlay: (overlay: Overlay, isShown: boolean) => void;
  readonly link: (node: TreeNode, link: NewLink) => void;
  /** All features of a piece, whose nodes are there already. */
  readonly piece: (added: readonly InsertedFeature[]) => Promise<void>;
}

/** Puts all into the file as it is read. */
export class LiveDocument implements DocumentTarget {
  readonly root: TreeNode;
  readonly part: Part;
  readonly isAgain = false;
  readonly #content: FileContent;
  readonly #onPiece: () => void;

  constructor(content: FileContent, root: TreeNode, onPiece: () => void) {
    this.root = root;
    this.part = { problems: 0, missingStyles: 0, shapesBefore: content.tree.root.shapes };
    this.#content = content;
    this.#onPiece = onPiece;
    content.documents.set(root, this.part);
  }

  shapesBefore(): number {
    return this.#content.tree.root.shapes;
  }

  archive(archive: Archive): number {
    const { archives } = this.#content.documents;
    this.part.archive ??= archives.newNumber();
    archives.set(this.part.archive, archive);
    return this.part.archive;
  }

  overlay(overlay: Overlay, isShown: boolean): void {
    this.#content.overlays.set(overlay);
    this.#content.extent.add(overlay.bbox, isShown);
  }

  link(node: TreeNode, link: NewLink): void {
    this.#content.links.add(node, link);
    this.#content.placeLink(node);
  }

  async piece(added: readonly InsertedFeature[]): Promise<void> {
    const { name, store, fields, features, extent } = this.#content;
    store.addFields(name, fields.takeAdded());
    // Each of them has a geometry with positions, so there is one box for each, in their order. Other
    // files can be read at the same time, so the first of them is not always the next one.
    const start = Number(added[0]?.feature.id ?? 0);
    const { changed } = await store.edit(added);
    for (const [index, { bbox }] of changed.entries()) {
      features.setBox(start + index, bbox);
      extent.add(bbox);
    }
    this.#onPiece();
  }
}

/** A new version of the document of a link, which is not in the file yet. */
export class Draft implements DocumentTarget {
  readonly root: TreeNode;
  readonly part: Part;
  readonly isAgain = true;
  readonly added: InsertedFeature[] = [];
  readonly overlays: Overlay[] = [];
  readonly links = new Map<TreeNode, NewLink>();
  inArchive: Archive | undefined;
  readonly #content: FileContent;

  /** @param node - The link, which has the version from before. */
  constructor(content: FileContent, node: TreeNode) {
    const { tree, documents } = content;
    const { shapesBefore = tree.root.shapes, archive } = documents.get(node) ?? {};
    this.root = KmlTree.draft(node.name);
    this.part = {
      problems: 0,
      missingStyles: 0,
      shapesBefore,
      ...(archive !== undefined && { archive }),
    };
    this.#content = content;
  }

  shapesBefore(): number {
    return this.part.shapesBefore + this.root.shapes;
  }

  archive(archive: Archive): number {
    this.part.archive ??= this.#content.documents.archives.newNumber();
    this.inArchive = archive;
    return this.part.archive;
  }

  overlay(overlay: Overlay): void {
    this.overlays.push(overlay);
  }

  link(node: TreeNode, link: NewLink): void {
    this.links.set(node, link);
  }

  async piece(added: readonly InsertedFeature[]): Promise<void> {
    for (const edit of added) {
      this.added.push(edit);
    }
    // The fields can be there before the features are.
    const { name, store, fields } = this.#content;
    store.addFields(name, fields.takeAdded());
  }
}
