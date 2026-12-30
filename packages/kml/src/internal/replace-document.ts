/** Puts a new version of a document into a file, or takes documents away that are not needed. */
import type { Draft } from "./document-target.js";
import type { FileContent } from "./file-content.js";
import { isSame, type Link } from "./link.js";
import { match } from "./tree-match.js";
import { allIn, type TreeNode } from "./tree-node.js";
import { KmlTree } from "./tree.js";

/** Takes the features of nodes out of the store, for `edit` of it. */
const withoutFeaturesOf = ({ name, features }: FileContent, nodes: Iterable<TreeNode>) =>
  [...nodes]
    .flatMap(({ id }) => features.of(id))
    .map((id) => ({ type: "delete", layer: name, id: `${id}` }) as const);

/**
 * Puts a new version of a document in the place of the one from before.
 *
 * @param node - The link that leads to it.
 * @param onImage - Is called when an image that both versions have was loaded again.
 */
export async function replaceDocument(
  content: FileContent,
  node: TreeNode,
  draft: Draft,
  onImage: () => void,
): Promise<void> {
  const { tree, store, features, overlays, documents, links, images } = content;
  const found = match(node, draft.root, (before, now) => {
    const [old, fresh] = [links.get(before), draft.links.get(now)];
    return old === undefined && fresh === undefined
      ? undefined
      : old !== undefined && fresh !== undefined && isSame(old.from, fresh);
  });
  const ids = new Map([...found.before].map(([now, { id }]) => [now.id, id]));
  // Nothing may be added to what is taken away from here on.
  for (const old of found.old) {
    links.remove(old);
  }
  const gone = withoutFeaturesOf(content, found.old);
  const { changed } = await store.edit([
    ...gone,
    ...draft.added.map((edit) => {
      const { node: id } = edit.feature.properties;
      const properties = { ...edit.feature.properties, node: ids.get(Number(id)) ?? Number(id) };
      return { ...edit, feature: { ...edit.feature, properties } };
    }),
  ]);
  // From here on all is done in one go, so that no image has only a part of it.
  const hrefs = new Set(found.old.flatMap(({ id }) => overlays.get(id)?.href ?? []));
  content.forget(found.old);
  for (const [index, { feature }] of draft.added.entries()) {
    const id = Number(feature.id);
    const own = features.get(id)?.node ?? -1;
    features.moveTo(id, ids.get(own) ?? own);
    // Each that is gone has one box, and so has each new one.
    features.setBox(id, changed[gone.length + index]?.bbox);
  }
  tree.replace(node, draft.root, found);
  for (const overlay of draft.overlays) {
    overlays.set({ ...overlay, node: ids.get(overlay.node) ?? overlay.node });
  }
  overlays.sort();
  documents.set(node, draft.part, draft.inArchive);
  const kept = new Map(found.kept.map(({ now, before }) => [now, before]));
  for (const [now, link] of draft.links) {
    const before = links.get(kept.get(now) ?? now);
    if (before === undefined) {
      links.add(now, link);
    } else {
      links.renew(before, link);
    }
  }
  content.cleanUp();
  // An overlay often has the same address each time, as an image of the weather does.
  for (const { href } of draft.overlays) {
    if (href !== undefined && hrefs.has(href)) {
      images.refresh(href, onImage);
    }
  }
}

/** Takes away what was loaded for links, which wait again after it. */
export async function dropDocuments(content: FileContent, dropped: readonly Link[]): Promise<void> {
  const { store, documents, links } = content;
  // Some can be gone, with what they were in.
  const nodes = dropped.map(({ node }) => node).filter((node) => links.get(node));
  const old = new Set(nodes.flatMap((node) => [...allIn(node)].slice(1)));
  for (const node of old) {
    links.remove(node);
  }
  await store.edit(withoutFeaturesOf(content, old));
  content.forget([...old]);
  for (const node of nodes) {
    documents.forget(node);
    KmlTree.unload(node);
  }
  content.cleanUp();
}
