/** Says what is in the tree of a file, for the page. */
import type { BoundingBox } from "@map-worker/core/plugin";
import { union } from "@map-worker/toolkit/drawing";

import type { KmlNode, KmlNodes, KmlPlace } from "../types.js";
import { boxOfRegions } from "./activity.js";
import type { FileContent } from "./file-content.js";
import { allIn, type TreeNode } from "./tree-node.js";
import { KmlTree } from "./tree.js";

export function nodeOf({ name, tree }: FileContent, id: number): TreeNode {
  const found = tree.get(id);
  if (found === undefined) {
    throw new Error(`The file "${name}" has no node ${id}`);
  }
  return found;
}

/** The image of an overlay or a point when it is loading or cannot be shown. */
export function missingImageOf(
  { features, overlays, images }: FileContent,
  node: number,
): KmlNode["image"] {
  const look = features.firstOf(node)?.look ?? -1;
  const { href } = overlays.get(node) ?? features.looks.icons.get(look) ?? {};
  return href === undefined ? undefined : images.missing(href);
}

function describe(content: FileContent, node: TreeNode): KmlNode {
  const image = missingImageOf(content, node.id);
  const link = content.links.get(node)?.state;
  return {
    ...KmlTree.describe(node),
    ...(link !== undefined && { link }),
    ...(image !== undefined && { image }),
  };
}

/** Some of what is directly in a node. */
export function nodesIn(
  content: FileContent,
  node: number,
  { offset, limit }: { readonly offset: number; readonly limit: number },
): KmlNodes {
  const parent = nodeOf(content, node);
  return {
    parent: describe(content, parent),
    nodes: (parent.children ?? [])
      .slice(offset, offset + limit)
      .map((child) => describe(content, child)),
  };
}

/** The box around some nodes: their shapes, and the regions of links that are not loaded. */
export function boxOfNodes(
  { features, overlays }: FileContent,
  nodes: Iterable<TreeNode>,
): BoundingBox | undefined {
  let box: BoundingBox | undefined;
  for (const node of nodes) {
    const { id } = node;
    box = union(box, overlays.get(id)?.bbox);
    if (node.link !== undefined) {
      box = union(box, boxOfRegions([node]));
    }
    for (const feature of features.of(id)) {
      box = union(box, features.get(feature)?.box);
    }
  }
  return box;
}

/** Where a node is, and how to highlight it. */
export function placeOf(content: FileContent, node: TreeNode): KmlPlace {
  const { features } = content;
  const { icons, all } = features.looks;
  const ids = node.children === undefined ? features.of(node.id) : [];
  const { look: normal = -1, highlight = -1 } = features.get(ids[0] ?? -1) ?? {};
  const look = normal === highlight || icons.has(highlight) ? undefined : all[highlight];
  const bbox = boxOfNodes(content, allIn(node));
  return {
    ids: ids.map(String),
    ...(bbox !== undefined && { bbox }),
    ...(look !== undefined && { highlight: look }),
  };
}
