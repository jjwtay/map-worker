/** Finds the styles of placemarks, which can come long after them. */
import {
  type KmlDocument,
  type KmlStyleResolver,
  kmzStyleResolver,
  styleResolver,
  type StyleState,
  type ZipEntry,
} from "@kml-ts/parser";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { KmlSink } from "./kml-sink.js";
import type { KmlStyle } from "./kml-style.js";

type Selectors = Parameters<KmlStyleResolver>[0];
type ReadOptions = NonNullable<Parameters<typeof kmzStyleResolver>[2]>;

interface Styled<Node> {
  readonly node: Node;
  readonly feature: Selectors;
}

/** The files of an archive, and which of them is the document. */
interface FilesOfArchive {
  readonly entries: readonly ZipEntry[];
  readonly main: ZipEntry | undefined;
}

export class PlacemarkStyles<Node> {
  readonly #sink: Pick<KmlSink<Node>, "styles" | "missingStyle">;
  readonly #options: ReadOptions;
  /** The placemarks whose styles were not there yet. */
  readonly #waiting: Styled<Node>[] = [];
  /** What a link to a shared style gives, for placemarks that have no style of their own. */
  readonly #shared = new Map<string, readonly [KmlStyle, KmlStyle]>();

  /** @param options - How other KML files of an archive are read. */
  constructor(sink: Pick<KmlSink<Node>, "styles" | "missingStyle">, options: ReadOptions) {
    this.#sink = sink;
    this.#options = options;
  }

  /** Gives a placemark its styles. Those that are not there yet are looked for at the end. */
  add(node: Node, feature: Selectors, styleOf: KmlStyleResolver): void {
    if (!this.#style(node, feature, styleOf)) {
      this.#later(node, feature);
    }
  }

  /**
   * Gives those that wait what there is in the end.
   *
   * @param last - The last piece, which has all shared styles.
   */
  async end(last: KmlDocument, archive: FilesOfArchive | undefined): Promise<void> {
    if (this.#waiting.length === 0) {
      return;
    }
    const styleOf =
      archive === undefined ? styleResolver(last) : await this.#archiveStyles(last, archive);
    for (const { node, feature } of this.#waiting) {
      if (!this.#style(node, feature, styleOf)) {
        this.#sink.missingStyle();
      }
    }
  }

  /** The styles of an archive, also those in other KML files that the placemarks link to. */
  async #archiveStyles(
    document: KmlDocument,
    { entries, main }: FilesOfArchive,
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
