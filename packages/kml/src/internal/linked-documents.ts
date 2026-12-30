/** Loads the documents that links lead to into a file, also again, and takes them away. */
import type { Web } from "@map-worker/toolkit/loading";

import { Archives } from "./archives.js";
import { readDocument } from "./document-reader.js";
import { Draft, LiveDocument } from "./document-target.js";
import type { FileContent } from "./file-content.js";
import type { Link } from "./link.js";
import type { Origin } from "./origin.js";
import { regionFor } from "./activity.js";
import type { Control } from "./refresh-times.js";
import { dropDocuments, replaceDocument } from "./replace-document.js";
import { allIn } from "./tree-node.js";
import { KmlTree } from "./tree.js";

/** The most bytes of a linked KML file in an archive, unpacked from it: 1.5 GB. */
const MAX_KML_BYTES = 1_500_000_000;

interface Hooks {
  /** Is called after each piece that is in the file. */
  readonly onPiece: () => void;
  /** Is called when an image that was there before was loaded again. */
  readonly onImage: () => void;
}

export class LinkedDocuments {
  readonly #content: FileContent;
  readonly #how: { readonly web: Web; readonly followsLinks: boolean };
  readonly #hooks: Hooks;
  /** Changes of what is there already are made one after another. */
  #changing: Promise<unknown> = Promise.resolve();

  constructor(
    content: FileContent,
    how: { readonly web: Web; readonly followsLinks: boolean },
    hooks: Hooks,
  ) {
    this.#content = content;
    this.#how = how;
    this.#hooks = hooks;
  }

  /** Reads what a link leads to into its node. */
  async load({ node, from, state }: Link, signal: AbortSignal): Promise<Control> {
    const content = this.#content;
    const { data, origin } = await this.#open(from, regionFor(node) !== undefined);
    const reading = {
      ...this.#how,
      source: { name: content.name, data },
      from: origin,
      signal,
    };
    // What it had before stays until all of the new version is there. It can also have a part of a
    // download that failed.
    if (state.type === "loaded" || node.children?.length !== 0) {
      const draft = new Draft(content, node);
      try {
        const { control } = await readDocument(content, draft, reading);
        await this.#change(async () => {
          signal.throwIfAborted();
          await replaceDocument(content, node, draft, this.#hooks.onImage);
        });
        return control;
      } catch (error) {
        content.forget([...allIn(draft.root)]);
        throw error;
      }
    }
    const target = new LiveDocument(content, node, this.#hooks.onPiece);
    const { control } = await readDocument(content, target, reading);
    signal.throwIfAborted();
    KmlTree.linkLoaded(node);
    return control;
  }

  /** Takes away what was loaded for links, which wait again after it. */
  async drop(links: readonly Link[]): Promise<void> {
    await this.#change(async () => dropDocuments(this.#content, links));
  }

  /** Finds the file of a link, which can be in an archive that is there already. */
  async #open(
    { href, origin }: Link["from"],
    hasRegion: boolean,
  ): Promise<{ readonly data: Blob | string; readonly origin: Origin }> {
    const address = origin.follow(href, hasRegion);
    if (!Archives.has(address)) {
      return { data: address, origin: origin.next(address) };
    }
    const entry = this.#content.documents.archives.find(address);
    if (entry === undefined) {
      throw new Error(`The archive has no file "${href}"`);
    }
    const bytes = await entry.bytes({ maxBytes: MAX_KML_BYTES });
    const entries = origin.archive?.entries ?? [];
    return {
      data: new Blob([new Uint8Array(bytes)]),
      origin: origin.next(address, { path: entry.path, entries }),
    };
  }

  async #change(change: () => Promise<void>): Promise<void> {
    const changing = this.#changing.then(change);
    this.#changing = changing.catch(() => {});
    await changing;
  }
}
