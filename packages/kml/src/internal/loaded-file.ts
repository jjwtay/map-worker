/** One file: loads it, and what it links to, and gives what is in it. */
import type { BoundingBox } from "@map-worker/core/plugin";
import type { Look } from "@map-worker/toolkit/drawing";
import { Web } from "@map-worker/toolkit/loading";
import type { MemoryStore, Shape } from "@map-worker/toolkit/store";

import type { KmlLayer, KmlNode, KmlNodes, KmlPlace, KmlStatus } from "../types.js";
import { Activity, boxOfRegions } from "./activity.js";
import { archiveLookup } from "./archives.js";
import { readDocument } from "./document-reader.js";
import { LiveDocument } from "./document-target.js";
import { Documents } from "./documents.js";
import type { Reading } from "./document-reader.js";
import { FileContent } from "./file-content.js";
import { FileImages } from "./file-images.js";
import { boxOfNodes, missingImageOf, nodeOf, nodesIn, placeOf } from "./file-nodes.js";
import type { Icon } from "./icon.js";
import { Images } from "./images.js";
import { LinkedDocuments } from "./linked-documents.js";
import { Links } from "./links.js";
import { Origin } from "./origin.js";
import type { Overlay } from "./overlay.js";
import type { View } from "./region.js";
import { allIn, type TreeNode } from "./tree-node.js";
import type { KmlTree } from "./tree.js";

/** The most bytes that a file can have. */
const MAX_BYTES = 1_500_000_000;

type OnLinks = (hasEnded: boolean, area?: BoundingBox) => void;

/** How a file is loaded, which is the same for all files of a plugin. */
export interface LoadOptions {
  readonly web?: Web;
  /** What all files share, so that an icon is only loaded once. */
  readonly images?: Images;
  readonly followsLinks?: boolean | undefined;
  readonly maxBytes?: number | undefined;
}

export class LoadedFile {
  readonly #content: FileContent;
  readonly #links: Links;
  readonly #how: Reading;
  readonly #loading = new AbortController();
  #status: KmlStatus = { type: "loading", bytes: 0 };
  #onPiece = (): void => {};
  #onLinks: OnLinks = () => {};
  /** Is called when a new image of an area is needed to know whether links in it are to be loaded. */
  onLook: (area: BoundingBox) => void = () => {};

  constructor(
    readonly source: KmlLayer,
    {
      web = new Web(),
      images = new Images(),
      followsLinks = true,
      maxBytes = MAX_BYTES,
    }: LoadOptions = {},
  ) {
    const { name, title = name, data } = source;
    const { signal } = this.#loading;
    this.#how = { web, followsLinks, maxBytes };
    const documents = new Documents();
    this.#links = new Links({
      load: async (link, stopping) => linked.load(link, stopping),
      changed: (ended, isRefresh = false) => {
        // What was there before a refresh can have been anywhere.
        const area = ended && !isRefresh ? this.boxOf(allIn(ended.node)) : undefined;
        this.#onLinks(ended !== undefined && (isRefresh || area !== undefined), area);
      },
      look: (links) => {
        const area = boxOfRegions(links.map(({ node }) => node));
        if (area !== undefined) {
          this.onLook(area);
        }
      },
      drop: async (links) => linked.drop(links),
    });
    const base = typeof data === "string" ? data : undefined;
    this.#content = new FileContent(
      { name, title },
      {
        documents,
        links: this.#links,
        images: new FileImages(web, images, base, signal, documents.archives),
      },
    );
    const linked = new LinkedDocuments(this.#content, this.#how, {
      onPiece: () => this.#onPiece(),
      onImage: () => this.#onLinks(true),
    });
  }

  get name(): string {
    return this.#content.name;
  }

  get tree(): KmlTree {
    return this.#content.tree;
  }

  get store(): MemoryStore {
    return this.#content.store;
  }

  get status(): KmlStatus {
    // Files that are linked can come long after the file itself is loaded.
    const { features, documents } = this.#content;
    return this.#status.type === "loaded"
      ? { ...this.#status, features: features.count, ...documents.problems() }
      : this.#status;
  }

  /** The box around all that it has so far. Hidden overlays only count when there is nothing else. */
  get box(): BoundingBox | undefined {
    return this.#content.extent.box;
  }

  get looks(): readonly Look[] {
    return this.#content.features.looks.all;
  }

  /** The icons of points, by the numbers of their looks. */
  get icons(): ReadonlyMap<number, Icon> {
    return this.#content.features.looks.icons;
  }

  /** What gets the images of the overlays and icons. */
  get images(): FileImages {
    return this.#content.images;
  }

  stop(): void {
    this.#loading.abort();
    this.#links.stop();
    this.images.dispose();
  }

  /** Shows or hides what is in a node, and loads the links in it. Gives the shapes that changed. */
  show(node: TreeNode, shown: boolean): readonly TreeNode[] {
    const changed = this.tree.setShown(node, shown);
    if (shown) {
      this.#links.startShown();
      this.#links.retry(changed);
    }
    return changed;
  }

  /**
   * Loads the links whose regions are active in an image.
   *
   * @param isAhead - Whether nobody waits for the image, so that other links go first.
   */
  loadIn(view: View, isAhead = false): void {
    if (this.#content.hasRegions && this.#status.type === "loaded") {
      this.#links.startIn(view, new Activity(view), isAhead);
    }
  }

  /** Tries the links that failed again. Says whether there were any. */
  retryLinks(): boolean {
    return this.#links.retry();
  }

  /**
   * Reads the file. A failure is in its `status`. It does not wait for the files that it links to.
   *
   * @param onPiece - Is called after each piece, also of files that are linked.
   * @param onLinks - Is called when the state of a link is another one, whether there can be
   * other things to draw, and where, when that is not everywhere.
   */
  async load(onPiece: () => void, onLinks: OnLinks = () => {}): Promise<void> {
    this.#onPiece = onPiece;
    this.#onLinks = onLinks;
    const { source } = this;
    const start = performance.now();
    let count = 0;
    let total: number | undefined = source.bytes;
    const target = new LiveDocument(this.#content, this.tree.root, onPiece);
    try {
      const { origin } = await readDocument(this.#content, target, {
        ...this.#how,
        source,
        from: new Origin(typeof source.data === "string" ? source.data : undefined),
        signal: this.#loading.signal,
        total: (bytes) => {
          total = bytes;
        },
        bytes: (more) => {
          count += more;
          this.#status = { type: "loading", bytes: count, ...(total !== undefined && { total }) };
        },
      });
      const { archive } = origin;
      this.images.loaded(archive && archiveLookup(archive.path, archive.entries));
      const milliseconds = performance.now() - start;
      const { count: features } = this.#content.features;
      this.#status = { type: "loaded", milliseconds, features, problems: 0, missingStyles: 0 };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#status = { type: "failed", message, features: this.#content.features.count };
      return;
    }
    this.#links.startShown();
  }

  /**
   * What is to be drawn in a box, the lowest first, each with the number of its look.
   *
   * @param view - The image, for what is only drawn at some scales.
   */
  async shapes(box: BoundingBox, signal: AbortSignal, view?: View): Promise<readonly Shape[]> {
    return this.#content.shapesIn(box, signal, view);
  }

  /** The overlays that are to be drawn in a box, the lowest first. */
  overlays(box: BoundingBox, view?: View): readonly Overlay[] {
    return this.#content.overlaysIn(box, view);
  }

  node(id: number): TreeNode {
    return nodeOf(this.#content, id);
  }

  /** Some of what is directly in a node. */
  nodes(node: number, offset: number, limit: number): KmlNodes {
    return nodesIn(this.#content, node, { offset, limit });
  }

  /** The image of an overlay or a point when it is loading or cannot be shown. */
  missingImageOf(node: number): KmlNode["image"] {
    return missingImageOf(this.#content, node);
  }

  /** The box around some nodes: their shapes, and the regions of links that are not loaded. */
  boxOf(nodes: Iterable<TreeNode>): BoundingBox | undefined {
    return boxOfNodes(this.#content, nodes);
  }

  place(node: TreeNode): KmlPlace {
    return placeOf(this.#content, node);
  }
}
