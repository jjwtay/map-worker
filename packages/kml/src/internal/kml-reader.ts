/** Goes through the pieces of a KML file, and says what is in them. */
import { toGeoJson } from "@kml-ts/geojson";
import {
  type KmlDocument,
  type KmlStyleResolver,
  kmzStyleResolver,
  parseKmlStream,
  styleResolver,
  type StyleState,
  type ZipEntry,
} from "@kml-ts/parser";
import { fflateAdapter } from "@kml-ts/zip-adapter-fflate";
import { yieldToMessages } from "@map-worker/core/plugin";
import { bytesOf, openSource, type Web } from "@map-worker/toolkit/loading";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { KmlFile } from "../types.js";
import type { Archive } from "./archives.js";
import type { Geometry } from "./geometry.js";
import type { KmlStyle } from "./looks.js";
import type { GroundOverlay, KmlFeature, NetworkLink } from "./overlay.js";
import { type Control, expiryOf } from "./refresh-times.js";

type Selectors = Parameters<KmlStyleResolver>[0];

/** The most that the KML in an archive can have when it is unpacked: 1.5 GB. */
const MAX_KML_BYTES = 1_500_000_000;

/** What takes what is in a file. `Node` is what it makes of a feature. */
export interface KmlSink<Node> {
  /** The one that all others are in. */
  readonly root: Node;
  /** Is called with the outermost feature of each piece, before all that is in it. */
  readonly piece: (root: KmlFeature) => void;
  readonly container: (parent: Node, feature: KmlFeature, visible: boolean) => Node;
  readonly placemark: (
    parent: Node,
    feature: KmlFeature,
    content: { readonly geometry: Geometry | null; readonly properties: object },
    visible: boolean,
  ) => Node;
  readonly overlay: (
    parent: Node,
    feature: GroundOverlay,
    geometry: Geometry | null,
    visible: boolean,
  ) => void;
  /** The file is an archive. This is called before all that is in it. */
  readonly archive: (archive: Archive) => void;
  readonly link: (parent: Node, feature: NetworkLink, visible: boolean) => void;
  /** What is not drawn, such as an overlay of the screen. */
  readonly other: (parent: Node, feature: KmlFeature) => void;
  /** The styles of a placemark, which can come long after it. */
  readonly styles: (node: Node, normal: KmlStyle, highlight: KmlStyle) => void;
  readonly problem: () => void;
  readonly missingStyle: () => void;
  /** Is called after each piece. */
  readonly pieceDone: () => Promise<void>;
  readonly total: (bytes: number | undefined) => void;
  readonly bytes: (count: number) => void;
}

interface OpenContainer<Node> {
  readonly feature: KmlFeature;
  readonly node: Node;
}

interface Styled<Node> {
  readonly node: Node;
  readonly feature: Selectors;
}

function childrenOf(feature: KmlFeature): readonly KmlFeature[] | undefined {
  return feature.kind === "Document" || feature.kind === "Folder"
    ? (feature.AbstractFeatureGroup ?? [])
    : undefined;
}

/** A folder that goes on in the next piece is there again, as another object with the same name. */
function goesOn(before: KmlFeature, now: KmlFeature): boolean {
  return before.kind === now.kind && before.name === now.name && before.id === now.id;
}

/** Whether these are the first bytes of a zip archive. Names can be wrong. */
function isZip(start: Uint8Array): boolean {
  return [0x50, 0x4b, 3, 4].every((byte, index) => start[index] === byte);
}

export class KmlReader<Node> {
  readonly #sink: KmlSink<Node>;
  readonly #web: Web;
  /** The documents and folders at the end of the last piece, from the outermost. */
  #open: readonly OpenContainer<Node>[] = [];
  /** The placemarks whose styles were not there yet. */
  readonly #waiting: Styled<Node>[] = [];
  /** What a link to a shared style gives, for placemarks that have no style of their own. */
  readonly #shared = new Map<string, readonly [KmlStyle, KmlStyle]>();

  /** How KML is read. With `onReport`, a value that is not right is left out. */
  readonly #options = {
    onReport: ({ message }: { readonly message: string }): void => {
      // Files often have elements of their own. Nothing that can be drawn is lost with them.
      if (!message.startsWith("unknown")) {
        this.#sink.problem();
      }
    },
    maxKmlBytes: MAX_KML_BYTES,
  } as const;

  constructor(sink: KmlSink<Node>, web: Web) {
    this.#sink = sink;
    this.#web = web;
  }

  /**
   * Reads the file, and gives what is said of when to load it again.
   *
   * @param within - The archive that the file is from, when it is not the archive itself.
   * @param isAgain - Whether it was loaded before.
   */
  async read(
    source: KmlFile,
    signal: AbortSignal,
    { within, isAgain }: { readonly within?: Archive | undefined; readonly isAgain?: boolean } = {},
  ): Promise<Control> {
    const { chunks, start, headers, total } = await openSource(source.data, this.#web, {
      onBytes: this.#sink.bytes,
      signal,
      isAgain: isAgain === true,
    });
    let expires = headers && expiryOf(headers, Date.now());
    let least: number | undefined;
    this.#sink.total(total ?? source.bytes);
    const archive = isZip(start) ? await bytesOf(chunks) : undefined;
    // Only the table of contents is read here, and a file when it is needed.
    const own = archive === undefined ? undefined : await fflateAdapter.read(archive);
    const entries = own ?? within?.entries;
    const main = entries?.find(({ path }) =>
      own === undefined ? path === within?.path : /\.kml$/i.test(path),
    );
    if (own !== undefined) {
      this.#sink.archive({ path: main?.path ?? "doc.kml", entries: own });
    }
    const pieces =
      archive === undefined
        ? parseKmlStream(chunks, saxAdapter, this.#options)
        : parseKmlStream(archive, saxAdapter, { ...this.#options, zip: fflateAdapter });
    let last: KmlDocument | undefined;
    for await (const piece of pieces) {
      signal.throwIfAborted();
      last = piece;
      const control = piece.kml.NetworkLinkControl;
      const time = Date.parse(control?.expires ?? "");
      expires = Number.isNaN(time) ? expires : time;
      least = control?.minRefreshPeriod ?? least;
      this.#piece(piece);
      await this.#sink.pieceDone();
      // Images are drawn, and other files are loaded, between the pieces.
      await yieldToMessages();
    }
    if (last !== undefined && this.#waiting.length > 0) {
      const styleOf =
        entries === undefined
          ? styleResolver(last)
          : await this.#archiveStyles(last, entries, main);
      for (const { node, feature } of this.#waiting) {
        if (!this.#style(node, feature, styleOf)) {
          this.#sink.missingStyle();
        }
      }
    }
    return { ...(expires !== undefined && { expires }), ...(least !== undefined && { least }) };
  }

  /** The styles of an archive, also those in other KML files that the placemarks link to. */
  async #archiveStyles(
    document: KmlDocument,
    entries: readonly ZipEntry[],
    main: ZipEntry | undefined,
  ): Promise<KmlStyleResolver> {
    const files = entries.filter((entry) => entry !== main);
    const links = new Set(this.#waiting.map(({ feature }) => feature.styleUrl ?? ""));
    // The last piece has all shared styles, but not the placemarks of those before it.
    const root = document.kml.AbstractFeatureGroup;
    const group = [
      ...(root === undefined ? [] : [root]),
      ...[...links].map((styleUrl) => ({ kind: "Placemark", styleUrl }) as const),
    ];
    const whole = {
      ...document,
      kml: {
        ...document.kml,
        AbstractFeatureGroup: { kind: "Document", AbstractFeatureGroup: group },
      },
      // Its features are those of the version of the document, which the compiler cannot follow.
    } as KmlDocument;
    return kmzStyleResolver(
      { document: whole, path: main?.path ?? "doc.kml", files },
      saxAdapter,
      this.#options,
    );
  }

  #piece(piece: KmlDocument): void {
    const root = piece.kml.AbstractFeatureGroup;
    if (root === undefined) {
      return;
    }
    this.#sink.piece(root);
    const contents = new Map<KmlFeature, { geometry: Geometry | null; properties: object }>();
    const { features } = toGeoJson(piece, {
      folders: false,
      onReport: () => this.#sink.problem(),
      // This is how a feature of GeoJSON says which one of KML it is from.
      style: (_style, feature) => ({ "kml:feature": feature }),
    });
    for (const { geometry, properties } of features) {
      const { "kml:feature": feature, ...own } = properties;
      contents.set(feature as KmlFeature, { geometry, properties: own });
    }

    const styleOf = styleResolver(piece);
    const nodes = new Map<KmlFeature, Node>();
    // `level` is there for what may go on from the last piece, which is the first of each.
    const visit = (feature: KmlFeature, parent: Node, visible: boolean, level?: number): void => {
      const children = childrenOf(feature);
      const shown = visible && feature.visibility !== false;
      if (children === undefined) {
        const content = contents.get(feature);
        if (feature.kind === "Placemark" && content !== undefined) {
          const node = this.#sink.placemark(parent, feature, content, shown);
          if (!this.#style(node, feature, styleOf)) {
            this.#later(node, feature);
          }
        } else if (feature.kind === "NetworkLink") {
          this.#sink.link(parent, feature, shown);
        } else if (feature.kind === "GroundOverlay") {
          this.#sink.overlay(parent, feature, content?.geometry ?? null, shown);
        } else {
          this.#sink.other(parent, feature);
        }
        return;
      }
      const before = level === undefined ? undefined : this.#open[level];
      const again = before !== undefined && goesOn(before.feature, feature);
      // The outermost document is the file itself.
      const isFile = level === 0 && feature.kind === "Document";
      const node = again
        ? before.node
        : isFile
          ? parent
          : this.#sink.container(parent, feature, shown);
      nodes.set(feature, node);
      for (const [index, child] of children.entries()) {
        const mayGoOn = again && index === 0 && level !== undefined;
        visit(child, node, shown, mayGoOn ? level + 1 : undefined);
      }
    };
    visit(root, this.#sink.root, true, 0);

    const open: OpenContainer<Node>[] = [];
    for (let at: KmlFeature | undefined = root; at !== undefined; at = childrenOf(at)?.at(-1)) {
      const node = nodes.get(at);
      if (node !== undefined) {
        open.push({ feature: at, node });
      }
    }
    this.#open = open;
  }

  #later(node: Node, { styleUrl, AbstractStyleSelectorGroup: own }: Selectors): void {
    this.#waiting.push({
      node,
      feature: {
        ...(styleUrl !== undefined && { styleUrl }),
        ...(own !== undefined && { AbstractStyleSelectorGroup: own }),
      } as Selectors,
    });
  }

  /** Gives a placemark its styles, as far as they are there. Says whether they all are. */
  #style(node: Node, feature: Selectors, styleOf: KmlStyleResolver): boolean {
    const { styleUrl, AbstractStyleSelectorGroup: own } = feature;
    const link = own === undefined || own.length === 0 ? (styleUrl ?? "") : undefined;
    const known = link === undefined ? undefined : this.#shared.get(link);
    if (known !== undefined) {
      this.#sink.styles(node, ...known);
      return true;
    }
    const both = (["normal", "highlight"] satisfies StyleState[]).map((state) =>
      styleOf(feature, state),
    );
    const [normal, highlight] = both;
    if (normal === undefined || highlight === undefined) {
      return true;
    }
    this.#sink.styles(node, normal.style, highlight.style);
    const isComplete = both.every(({ missing }) => missing.length === 0);
    if (isComplete && link !== undefined) {
      this.#shared.set(link, [normal.style, highlight.style]);
    }
    return isComplete;
  }
}
