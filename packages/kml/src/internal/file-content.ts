/** What a file has in it: its tree, its shapes and overlays, its documents, and their links. */
import type { BoundingBox, FeatureEdit } from "@map-worker/core/plugin";
import { MemoryStore, type Shape } from "@map-worker/toolkit/store";

import { Activity, boxOfRegions } from "./activity.js";
import type { Documents } from "./documents.js";
import { DrawnFeatures } from "./drawn-features.js";
import { Extent } from "./extent.js";
import { Fields, FIRST_FIELDS } from "./fields.js";
import type { FileImages } from "./file-images.js";
import type { Links } from "./links.js";
import type { KmlFeature, Overlay } from "./overlay.js";
import { Overlays } from "./overlays.js";
import { type Region, regionOf, type View } from "./region.js";
import { isOn, type TreeNode } from "./tree-node.js";
import { KmlTree } from "./tree.js";

export type InsertedFeature = Extract<FeatureEdit, { readonly type: "insert" }>;

/** What of a file is made with the hooks of the one that loads it. */
interface Loading {
  readonly documents: Documents;
  readonly links: Links;
  readonly images: FileImages;
}

export class FileContent {
  readonly name: string;
  readonly tree: KmlTree;
  readonly store: MemoryStore;
  readonly fields = new Fields();
  readonly features = new DrawnFeatures();
  readonly overlays = new Overlays();
  readonly documents: Documents;
  readonly links: Links;
  /** Those of the overlays and icons. */
  readonly images: FileImages;
  readonly extent = new Extent();
  #hasRegions = false;

  constructor(
    { name, title }: { readonly name: string; readonly title: string },
    { documents, links, images }: Loading,
  ) {
    this.name = name;
    this.tree = new KmlTree(title);
    this.store = new MemoryStore([{ name, fields: FIRST_FIELDS, features: [] }]);
    this.documents = documents;
    this.links = links;
    this.images = images;
  }

  /** Whether anything in it has a region. Most files have none, and need not look for them. */
  get hasRegions(): boolean {
    return this.#hasRegions;
  }

  /** The region of a feature that is added. */
  regionOf(feature: KmlFeature): Region | undefined {
    const region = regionOf(feature);
    this.#hasRegions ||= region !== undefined;
    return region;
  }

  /**
   * What is to be drawn in a box, the lowest first, each with the number of its look.
   *
   * @param view - The image, for what is only drawn at some scales.
   */
  async shapesIn(box: BoundingBox, signal: AbortSignal, view?: View): Promise<readonly Shape[]> {
    const [found = []] = await this.store.shapes(this.name, [box], signal);
    const isActive = this.#activeIn(view);
    return found.flatMap(({ id, wkb }) => {
      const { node: number = -1, look: rule } = this.features.get(Number(id)) ?? {};
      const node = this.tree.get(number);
      return rule === undefined || node?.shown !== 1 || !isActive(node) ? [] : [{ id, wkb, rule }];
    });
  }

  /** The overlays that are to be drawn in a box, the lowest first. */
  overlaysIn(box: BoundingBox, view?: View): readonly Overlay[] {
    const isActive = this.#activeIn(view);
    return this.overlays.in(box).filter(({ node: id }) => {
      const node = this.tree.get(id);
      return node?.shown === 1 && isActive(node);
    });
  }

  /** A map has to go to the region of a link before that is loaded, so it is a part of the box. */
  placeLink(node: TreeNode): void {
    this.extent.add(boxOfRegions([node]), isOn(node));
  }

  /** Forgets all that is known of nodes which are gone, but for their features in the store. */
  forget(nodes: readonly TreeNode[]): void {
    for (const node of nodes) {
      this.features.forget(node.id);
      this.overlays.delete(node.id);
      this.documents.forget(node);
    }
    this.tree.forget(nodes);
  }

  /** Finds the box around all that is left, and forgets the images that nothing needs any more. */
  cleanUp(): void {
    this.extent.clear();
    for (const box of this.features.boxes()) {
      this.extent.add(box);
    }
    const overlays = this.overlays.all();
    for (const { node, bbox } of overlays) {
      this.extent.add(bbox, this.tree.get(node)?.shown === 1);
    }
    for (const { node } of this.links.all()) {
      this.placeLink(node);
    }
    const needed = [...overlays, ...this.features.looks.icons.values()];
    this.images.keep(new Set(needed.flatMap(({ href }) => href ?? [])));
  }

  /** Says what is active in an image. Without one, or without regions, all is. */
  #activeIn(view: View | undefined): (node: TreeNode) => boolean {
    if (view === undefined || !this.#hasRegions) {
      return () => true;
    }
    const activity = new Activity(view);
    return (node) => activity.isActive(node);
  }
}
