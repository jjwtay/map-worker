/** Adds the nodes of a document to the tree of its file, with what each has to draw. */
import type { FileContent, InsertedFeature } from "./file-content.js";
import { type Geometry, shapesOf } from "./geometry.js";
import type { KmlSink } from "./kml-sink.js";
import {
  type GroundOverlay,
  type KmlFeature,
  type NetworkLink,
  type Overlay,
  overlayOf,
} from "./overlay.js";
import { linkOf } from "./refresh-times.js";
import { titleOf } from "./title.js";
import type { TreeNode } from "./tree-node.js";

/** The times of the positions of a track. Data with the same name is no object that has them. */
function timesOf(properties: object): unknown {
  const track = "coordinateProperties" in properties ? properties.coordinateProperties : undefined;
  return typeof track === "object" && track !== null && "times" in track ? track.times : undefined;
}

export const hrefOf = (link: NetworkLink): string => linkOf(link)?.href?.trim() ?? "";

export function addFolder(content: FileContent, parent: TreeNode, feature: KmlFeature): TreeNode {
  const { name = "", open = false } = feature;
  const region = content.regionOf(feature);
  const folder = { kind: "folder", container: true, open, region } as const;
  return content.tree.add(parent, { name: name.trim() || "Folder", ...folder });
}

/** What is not drawn. */
export function addOther(
  { tree }: FileContent,
  parent: TreeNode,
  { name = "", kind }: KmlFeature,
): void {
  tree.add(parent, { name: name.trim() || kind.replace(/^gx:/, ""), kind: "other" });
}

/** Gives what is to be drawn, if anything. */
export function addOverlay(
  content: FileContent,
  parent: TreeNode,
  { feature, geometry }: { readonly feature: GroundOverlay; readonly geometry: Geometry | null },
  { isShown, resolve }: { readonly isShown: boolean; readonly resolve: (href: string) => string },
): Overlay | undefined {
  const { tree } = content;
  const name = feature.name?.trim() || "GroundOverlay";
  const found = overlayOf(tree.size, feature, geometry);
  if (found === undefined) {
    tree.add(parent, { name, kind: "other" });
    return undefined;
  }
  const region = content.regionOf(feature);
  tree.add(parent, { name, kind: "overlay", shown: isShown, region });
  return { ...found, href: found.href && resolve(found.href) };
}

/** Gives the node when the link is one that can be followed. */
export function addLink(
  content: FileContent,
  parent: TreeNode,
  feature: NetworkLink,
  { isShown, followsLinks }: { readonly isShown: boolean; readonly followsLinks: boolean },
): TreeNode | undefined {
  const { name = "", open = false } = feature;
  const title = name.trim() || "NetworkLink";
  if (!followsLinks || hrefOf(feature) === "") {
    content.tree.add(parent, { name: title, kind: "other" });
    return undefined;
  }
  const region = content.regionOf(feature);
  const link = { kind: "folder", container: true, isLink: true, region } as const;
  return content.tree.add(parent, { ...link, name: title, open, shown: isShown });
}

/** Gives the node, and its features for the store. */
export function addPlacemark(
  content: FileContent,
  parent: TreeNode,
  {
    feature,
    content: { geometry, properties },
  }: {
    readonly feature: KmlFeature;
    readonly content: Parameters<KmlSink<TreeNode>["placemark"]>[2];
  },
  {
    isShown,
    number,
    onProblem,
  }: {
    readonly isShown: boolean;
    /** For one without a name. */
    readonly number: number;
    /** Is called for each value that cannot be kept. */
    readonly onProblem: () => void;
  },
): { readonly node: TreeNode; readonly added: readonly InsertedFeature[] } {
  const shapes = shapesOf(geometry);
  const kind = shapes[0]?.kind ?? "other";
  const data = content.fields.read(feature, timesOf(properties), onProblem);
  const title = titleOf(feature.name, data, number);
  const region = content.regionOf(feature);
  const node = content.tree.add(parent, { name: title, kind, shown: isShown, region });
  const { description = null } = feature;
  const values = { ...data, node: node.id, name: title, description };
  const added = shapes.map((shape): InsertedFeature => ({
    type: "insert",
    layer: content.name,
    feature: {
      id: `${content.features.add(node.id, shape.kind)}`,
      geometry: shape.geometry,
      properties: values,
    },
  }));
  return { node, added };
}
