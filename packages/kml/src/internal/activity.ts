/** Which nodes are active: those whose regions have the right size on the map. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";

import { boxOfRegion, type Region, type View } from "./region.js";
import type { TreeNode } from "./tree-node.js";

/**
 * The region that a node has: its own, or that of the nearest thing that it is in. A document that a
 * link leads to has the region of the link, unless it says another one.
 */
export function regionFor(node: TreeNode): Region | undefined {
  for (let at: TreeNode | undefined = node; at !== undefined; at = at.parent) {
    const region = at.region ?? at.parent?.documentRegion;
    if (region !== undefined) {
      return region;
    }
  }
  return undefined;
}

/** The box around the regions of some nodes, such as links that are not loaded. */
export function boxOfRegions(nodes: readonly TreeNode[]): BoundingBox | undefined {
  return nodes.reduce<BoundingBox | undefined>((box, node) => {
    const region = regionFor(node);
    return region === undefined ? box : union(box, boxOfRegion(region));
  }, undefined);
}

/**
 * Says which nodes are active in an image. It depends on nothing but the scale. If it also asked
 * whether the region is in the image, a shape that reaches out of its region would be cut.
 */
export class Activity {
  readonly #fits: View["fits"];
  readonly #features = new Map<TreeNode, boolean>();
  readonly #contents = new Map<TreeNode, boolean>();

  constructor({ fits }: Pick<View, "fits">) {
    this.#fits = fits;
  }

  isActive(node: TreeNode): boolean {
    const { region, parent } = node;
    if (region === undefined) {
      return parent === undefined || this.#hasActiveContents(parent);
    }
    const known = this.#features.get(node);
    if (known !== undefined) {
      return known;
    }
    const isActive = this.#fits(region) && this.#isLinkActive(node);
    this.#features.set(node, isActive);
    return isActive;
  }

  #hasActiveContents(node: TreeNode): boolean {
    const known = this.#contents.get(node);
    if (known !== undefined) {
      return known;
    }
    const { documentRegion } = node;
    const isActive =
      (documentRegion === undefined || this.#fits(documentRegion)) && this.isActive(node);
    this.#contents.set(node, isActive);
    return isActive;
  }

  /** What has a region of its own is still only there while the link that it came from is active. */
  #isLinkActive(node: TreeNode): boolean {
    for (let at = node.parent; at !== undefined; at = at.parent) {
      if (at.isLink) {
        return this.isActive(at);
      }
    }
    return true;
  }
}
