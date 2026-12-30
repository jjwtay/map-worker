/** Goes through the pieces of a KML file, and says what is in them. */
import { toGeoJson } from "@kml-ts/geojson";
import {
  type KmlDocument,
  KmzError,
  parseKmlStream,
  type ParseKmlStreamOptions,
  styleResolver,
} from "@kml-ts/parser";
import { fflateAdapter } from "@kml-ts/zip-adapter-fflate";
import { yieldToMessages } from "@map-worker/core/plugin";
import { bytesOf, openSource, TooLarge, type Web } from "@map-worker/toolkit/loading";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { KmlLayer } from "../types.js";
import type { Archive } from "./archives.js";
import type { Geometry } from "./geometry.js";
import type { KmlSink } from "./kml-sink.js";
import type { KmlFeature } from "./overlay.js";
import { PlacemarkStyles } from "./placemark-styles.js";
import { type Control, expiryOf } from "./refresh-times.js";

interface From {
  /** The archive that the file is from, when it is not the archive itself. */
  readonly within?: Archive | undefined;
  /** Whether it was loaded before. */
  readonly isAgain?: boolean;
}

interface OpenContainer<Node> {
  readonly feature: KmlFeature;
  readonly node: Node;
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
  readonly #styles: PlacemarkStyles<Node>;

  /** How KML is read. With `onReport`, a value that is not right is left out. */
  readonly #options: ParseKmlStreamOptions & { readonly maxKmlBytes: number };

  /** @param how - Loads it, and says how many bytes it can have. */
  constructor(
    sink: KmlSink<Node>,
    { web, maxBytes }: { readonly web: Web; readonly maxBytes: number },
  ) {
    this.#sink = sink;
    this.#web = web;
    this.#options = {
      onReport: ({ message }) => {
        // Files often have elements of their own. Nothing that can be drawn is lost with them.
        if (!message.startsWith("unknown")) {
          sink.problem();
        }
      },
      maxKmlBytes: maxBytes,
    };
    this.#styles = new PlacemarkStyles(sink, this.#options);
  }

  /**
   * Reads the file, and gives what is said of when to load it again.
   *
   * @param from - What is known of where it is from.
   */
  async read(source: KmlLayer, signal: AbortSignal, from: From = {}): Promise<Control> {
    try {
      return await this.#read(source, signal, from);
    } catch (error) {
      // The message of the parser is about an option that this plugin does not have.
      const isTooLarge = error instanceof KmzError && error.cause instanceof RangeError;
      throw isTooLarge ? new TooLarge(this.#options.maxKmlBytes) : error;
    }
  }

  async #read(source: KmlLayer, signal: AbortSignal, { within, isAgain }: From): Promise<Control> {
    const { chunks, start, headers, total } = await openSource(source.data, this.#web, {
      maxBytes: this.#options.maxKmlBytes,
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
    if (last !== undefined) {
      await this.#styles.end(last, entries && { entries, main });
    }
    return { ...(expires !== undefined && { expires }), ...(least !== undefined && { least }) };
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
          this.#styles.add(node, feature, styleOf);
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
}
