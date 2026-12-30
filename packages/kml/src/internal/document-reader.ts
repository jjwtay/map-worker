/** Reads a document, and puts what is in it where it belongs. */
import type { Web } from "@map-worker/toolkit/loading";

import type { KmlLayer } from "../types.js";
import { Archives } from "./archives.js";
import {
  addFolder,
  addLink,
  addOther,
  addOverlay,
  addPlacemark,
  hrefOf,
} from "./document-nodes.js";
import type { DocumentTarget } from "./document-target.js";
import type { FileContent, InsertedFeature } from "./file-content.js";
import { KmlReader } from "./kml-reader.js";
import type { KmlSink } from "./kml-sink.js";
import type { Origin } from "./origin.js";
import { type Control, refreshOf } from "./refresh-times.js";
import type { TreeNode } from "./tree-node.js";

/** How to read all documents of a file. */
export interface Reading {
  readonly web: Web;
  /** Whether links to other files are loaded. */
  readonly followsLinks: boolean;
  /** The most bytes that each can have. */
  readonly maxBytes: number;
}

/** What to read, and how. */
export interface DocumentSource
  extends Reading, Partial<Pick<KmlSink<TreeNode>, "total" | "bytes">> {
  readonly source: KmlLayer;
  readonly from: Origin;
  readonly signal: AbortSignal;
}

/** Gives where the document is from, which can be in an archive, and when to load it again. */
export async function readDocument(
  content: FileContent,
  target: DocumentTarget,
  { source, from, web, followsLinks, maxBytes, signal, total, bytes }: DocumentSource,
): Promise<{ readonly origin: Origin; readonly control: Control }> {
  const { root, part } = target;
  let origin = from;
  /** The features of the piece that is being read. */
  let added: InsertedFeature[] = [];
  const onProblem = (): void => {
    part.problems += 1;
  };
  // The links of the file itself stay as they are, for messages.
  const resolve = (href: string): string => (from.level === 0 ? href : origin.resolve(href));
  // The link can be hidden while its file is loading.
  const isShownNow = (visible: boolean): boolean => visible && root.link?.isShown !== false;

  const sink: KmlSink<TreeNode> = {
    root,
    piece: (outermost) => {
      content.fields.addSchemas(outermost);
      if (outermost.kind === "Document") {
        root.documentRegion ??= content.regionOf(outermost);
      }
    },
    container: (parent, feature) => addFolder(content, parent, feature),
    placemark: (parent, feature, inIt, visible) => {
      const isShown = isShownNow(visible);
      const number = target.shapesBefore() + 1;
      const placemark = { feature, content: inIt };
      const found = addPlacemark(content, parent, placemark, { isShown, number, onProblem });
      added.push(...found.added);
      return found.node;
    },
    overlay: (parent, feature, geometry, visible) => {
      const isShown = isShownNow(visible);
      const found = addOverlay(content, parent, { feature, geometry }, { isShown, resolve });
      if (found !== undefined) {
        target.overlay(found, isShown);
      }
    },
    archive: (archive) => {
      origin = from.inside(archive, Archives.addressOf(target.archive(archive), archive));
    },
    link: (parent, feature, visible) => {
      const node = addLink(content, parent, feature, {
        isShown: isShownNow(visible),
        followsLinks,
      });
      if (node !== undefined) {
        target.link(node, { href: hrefOf(feature), origin, refresh: refreshOf(feature) });
      }
    },
    other: (parent, feature) => addOther(content, parent, feature),
    styles: ({ id }, normal, highlight) =>
      content.features.setStyles(id, { normal, highlight }, resolve),
    problem: onProblem,
    missingStyle: () => {
      part.missingStyles += 1;
    },
    total: total ?? (() => {}),
    bytes: bytes ?? (() => {}),
    pieceDone: async () => {
      const piece = added;
      added = [];
      await target.piece(piece);
    },
  };
  const control = await new KmlReader(sink, { web, maxBytes }).read(source, signal, {
    within: from.archive,
    isAgain: target.isAgain,
  });
  content.overlays.sort();
  return { origin, control };
}
