/** One file: its tree, its shapes, and how they look. */
import type { BoundingBox, FeatureEdit } from "@map-worker/core/plugin";
import type { Look } from "@map-worker/features/drawing";
import { MemoryStore, type Shape } from "@map-worker/features/store";

import type { KmlFile, KmlNode, KmlNodes, KmlPlace, KmlStatus } from "../types.js";
import { Fields, FIRST_FIELDS } from "./fields.js";
import { type Geometry, shapesOf, union } from "./geometry.js";
import type { Icon } from "./icon.js";
import { Images } from "./images.js";
import { KmlReader, type KmlSink } from "./kml-reader.js";
import { Looks } from "./looks.js";
import { type Link, Links } from "./links.js";
import { Origin } from "./origin.js";
import {
  type GroundOverlay,
  type KmlFeature,
  type NetworkLink,
  type Overlay,
  overlayOf,
} from "./overlay.js";
import { archiveLookup, Archives } from "./archives.js";
import { FileImages } from "./file-images.js";
import { titleOf } from "./title.js";
import { KmlTree, type TreeNode } from "./tree.js";
import { Web } from "./web.js";

/** One node can have an area, lines and points, each with a look of its own. */
interface Drawn {
  readonly node: number;
  readonly kind: "area" | "line" | "point";
}

/** The times of the positions of a track. Data with the same name is no object that has them. */
function timesOf(properties: object): unknown {
  const track = "coordinateProperties" in properties ? properties.coordinateProperties : undefined;
  return typeof track === "object" && track !== null && "times" in track ? track.times : undefined;
}

/** The link of any version of KML. */
function hrefOf(link: NetworkLink): string {
  const found =
    "AbstractLinkGroup" in link
      ? link.AbstractLinkGroup
      : "Link" in link || "Url" in link
        ? (link.Link ?? link.Url)
        : undefined;
  return found?.href?.trim() ?? "";
}

/** The most bytes of a linked KML file in an archive, unpacked from it: 1.5 GB. */
const MAX_KML_BYTES = 1_500_000_000;

export class LoadedFile {
  readonly name: string;
  readonly tree: KmlTree;
  readonly store: MemoryStore;
  readonly #fields: Fields;
  /** What could not be read of the file, and of those that it links to. */
  #problems = 0;
  #missingStyles = 0;
  readonly #archives = new Archives();
  readonly #links: Links;
  readonly #followsLinks: boolean;
  #onPiece = (): void => {};
  #onLinks: (hasEnded: boolean) => void = () => {};
  /** The features of the piece that is being read. */
  #added: FeatureEdit[] = [];
  /** The box of each feature that is in the store, by the number in its id. */
  readonly #boxes: BoundingBox[] = [];
  readonly #looks = new Looks();
  /** The number of its look, and of the highlighted one, by the number in the id of a feature. */
  readonly #normal: number[] = [];
  readonly #highlight: number[] = [];
  readonly #drawn: Drawn[] = [];
  /** The first feature of each node. Those of one node follow each other. */
  readonly #firstOf = new Map<number, number>();
  /** The overlays by their node, the lowest first once the file is loaded. */
  #overlays = new Map<number, Overlay>();
  readonly #fileImages: FileImages;
  readonly #web: Web;
  readonly #loading = new AbortController();
  #status: KmlStatus = { type: "loading", bytes: 0 };
  #box: BoundingBox | undefined;
  /** The box around the overlays that are hidden at first. */
  #hiddenBox: BoundingBox | undefined;

  constructor(
    readonly source: KmlFile,
    web = new Web(),
    images = new Images(),
    followsLinks = true,
  ) {
    const { name, title = name, data } = source;
    this.name = name;
    this.#fields = new Fields(() => {
      this.#problems += 1;
    });
    this.tree = new KmlTree(title);
    this.#web = web;
    const base = typeof data === "string" ? data : undefined;
    this.#fileImages = new FileImages(web, images, base, this.#loading.signal, this.#archives);
    this.#followsLinks = followsLinks;
    this.#links = new Links(
      async (link) => this.#follow(link),
      (hasEnded) => this.#onLinks(hasEnded),
    );
    this.store = new MemoryStore([{ name: this.name, fields: FIRST_FIELDS, features: [] }]);
  }

  get status(): KmlStatus {
    // Files that are linked can have problems long after the file itself is loaded.
    return this.#status.type === "loaded"
      ? { ...this.#status, problems: this.#problems, missingStyles: this.#missingStyles }
      : this.#status;
  }

  /** The box around all that it has so far. Hidden overlays only count when there is nothing else. */
  get box(): BoundingBox | undefined {
    return this.#box ?? this.#hiddenBox;
  }

  get looks(): readonly Look[] {
    return this.#looks.all;
  }

  /** The icons of points, by the numbers of their looks. */
  get icons(): ReadonlyMap<number, Icon> {
    return this.#looks.icons;
  }

  stop(): void {
    this.#loading.abort();
    this.#fileImages.dispose();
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

  /** Tries the links that failed again. Says whether there were any. */
  retryLinks(): boolean {
    return this.#links.retry();
  }

  /**
   * Reads the file. A failure is in its `status`. It does not wait for the files that it links to.
   *
   * @param onPiece - Is called after each piece, also of files that are linked.
   * @param onLinks - Is called when the state of a link is another one, and whether one has ended.
   */
  async load(onPiece: () => void, onLinks: (hasEnded: boolean) => void = () => {}): Promise<void> {
    this.#onPiece = onPiece;
    this.#onLinks = onLinks;
    const { source } = this;
    const start = performance.now();
    let count = 0;
    let total: number | undefined = source.bytes;
    const progress = (): void => {
      this.#status = {
        type: "loading",
        bytes: count,
        ...(total !== undefined && { total }),
      };
    };
    const base = typeof source.data === "string" ? source.data : undefined;
    try {
      const origin = await this.#read(source, this.tree.root, new Origin(base), {
        total: (bytes) => {
          total = bytes;
        },
        bytes: (more) => {
          count += more;
          progress();
        },
      });
      const { archive } = origin;
      this.#fileImages.loaded(archive && archiveLookup(archive.path, archive.entries));
      const milliseconds = performance.now() - start;
      this.#status = { type: "loaded", milliseconds, problems: 0, missingStyles: 0 };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.#status = { type: "failed", message };
      return;
    }
    this.#links.startShown();
  }

  /** Reads what a link leads to into its node. */
  async #follow({ node, href, origin }: Link): Promise<void> {
    const address = origin.follow(href);
    let [data, next]: [Blob | string, Origin] = [address, origin.next(address)];
    if (Archives.has(address)) {
      const entry = this.#archives.find(address);
      if (entry === undefined) {
        throw new Error(`The archive has no file "${href}"`);
      }
      const bytes = await entry.bytes({ maxBytes: MAX_KML_BYTES });
      data = new Blob([new Uint8Array(bytes)]);
      const entries = origin.archive?.entries ?? [];
      next = origin.next(address, { path: entry.path, entries });
    }
    await this.#read({ name: this.name, data }, node, next);
    KmlTree.linkLoaded(node);
    this.#links.startShown();
  }

  /** Reads a document into a node, and gives where it is from, which can be in an archive. */
  async #read(
    source: KmlFile,
    root: TreeNode,
    from: Origin,
    { total, bytes }: Partial<Pick<KmlSink<TreeNode>, "total" | "bytes">> = {},
  ): Promise<Origin> {
    const { tree } = this;
    let origin = from;
    // The links of the file itself stay as they are, for messages.
    const resolve = (href: string): string => (from.level === 0 ? href : origin.resolve(href));
    // The link can be hidden while its file is loading.
    const isShown = (visible: boolean): boolean => visible && root.link?.isShown !== false;
    const sink: KmlSink<TreeNode> = {
      root,
      piece: (outermost) => this.#fields.addSchemas(outermost),
      container: (parent, { name = "", open = false }) =>
        tree.add(parent, { name: name.trim() || "Folder", kind: "folder", container: true, open }),
      placemark: (parent, feature, content, visible) =>
        this.#placemark(parent, feature, content, isShown(visible)),
      overlay: (parent, feature, geometry, visible) =>
        this.#overlay(parent, feature, geometry, isShown(visible), resolve),
      archive: (archive) => {
        origin = from.inside(archive, this.#archives.add(archive));
      },
      link: (parent, feature, visible) => this.#link(parent, feature, isShown(visible), origin),
      other: (parent, { name = "", kind }) => {
        tree.add(parent, { name: name.trim() || kind.replace(/^gx:/, ""), kind: "other" });
      },
      styles: (node, normal, highlight) => {
        for (const feature of this.#featuresOf(node.id)) {
          const { kind = "area" } = this.#drawn[feature] ?? {};
          this.#normal[feature] = this.#looks.numberOf(normal, kind, node.id, resolve);
          this.#highlight[feature] = this.#looks.numberOf(highlight, kind, node.id, resolve);
        }
      },
      problem: () => {
        this.#problems += 1;
      },
      missingStyle: () => {
        this.#missingStyles += 1;
      },
      total: total ?? (() => {}),
      bytes: bytes ?? (() => {}),
      pieceDone: async () => {
        await this.#keep();
        this.#onPiece();
      },
    };
    await new KmlReader(sink, this.#web).read(source, this.#loading.signal, from.archive);
    // The sort is stable, so of those with the same order the first in the file is the lowest.
    this.#overlays = new Map([...this.#overlays].toSorted(([, a], [, b]) => a.order - b.order));
    return origin;
  }

  /** What is to be drawn in a box, the lowest first, each with the number of its look. */
  async shapes(box: BoundingBox, signal: AbortSignal): Promise<readonly Shape[]> {
    const [found = []] = await this.store.shapes(this.name, [box], signal);
    return found.flatMap(({ id, wkb }) => {
      const feature = Number(id);
      const { node = -1 } = this.#drawn[feature] ?? {};
      const rule = this.#normal[feature];
      return rule === undefined || this.tree.get(node)?.shown !== 1 ? [] : [{ id, wkb, rule }];
    });
  }

  /** The overlays that are to be drawn in a box, the lowest first. */
  overlays(box: BoundingBox): readonly Overlay[] {
    const [west, south, east, north] = box;
    return [...this.#overlays.values()].filter(
      ({ node, bbox }) =>
        this.tree.get(node)?.shown === 1 &&
        bbox[0] < east &&
        bbox[2] > west &&
        bbox[1] < north &&
        bbox[3] > south,
    );
  }

  /** What gets the images of the overlays and icons. */
  get images(): FileImages {
    return this.#fileImages;
  }

  /** Some of what is directly in a node. */
  nodes(node: number, offset: number, limit: number): KmlNodes {
    const parent = this.node(node);
    return {
      parent: this.#describe(parent),
      nodes: (parent.children ?? [])
        .slice(offset, offset + limit)
        .map((child) => this.#describe(child)),
    };
  }

  node(id: number): TreeNode {
    const found = this.tree.get(id);
    if (found === undefined) {
      throw new Error(`The file "${this.name}" has no node ${id}`);
    }
    return found;
  }

  /** The image of an overlay or a point when it is loading or cannot be shown. */
  missingImageOf(node: number): KmlNode["image"] {
    const look = this.#normal[this.#firstOf.get(node) ?? -1] ?? -1;
    const { href } = this.#overlays.get(node) ?? this.icons.get(look) ?? {};
    return href === undefined ? undefined : this.#fileImages.missing(href);
  }

  /** The box around the shapes in a node. */
  boxOf(nodes: Iterable<TreeNode>): BoundingBox | undefined {
    let box: BoundingBox | undefined;
    for (const { id } of nodes) {
      box = union(box, this.#overlays.get(id)?.bbox);
      for (const feature of this.#featuresOf(id)) {
        box = union(box, this.#boxes[feature]);
      }
    }
    return box;
  }

  place(node: TreeNode): KmlPlace {
    const features = node.children === undefined ? this.#featuresOf(node.id) : [];
    const [first = -1] = features;
    const [normal = -1, highlight = -1] = [this.#normal[first], this.#highlight[first]];
    const look =
      normal === highlight || this.icons.has(highlight) ? undefined : this.looks[highlight];
    const bbox = this.boxOf(this.tree.shapesIn(node));
    return {
      ids: features.map(String),
      ...(bbox !== undefined && { bbox }),
      ...(look !== undefined && { highlight: look }),
    };
  }

  #describe(node: TreeNode): KmlNode {
    const image = this.missingImageOf(node.id);
    const link = this.#links.stateOf(node.id);
    return {
      ...KmlTree.describe(node),
      ...(link !== undefined && { link }),
      ...(image !== undefined && { image }),
    };
  }

  /** Puts the features of a piece into the store. */
  async #keep(): Promise<void> {
    const edits = this.#added;
    this.#added = [];
    this.store.addFields(this.name, this.#fields.takeAdded());
    // Each of them has a geometry with positions, so there is one box for each, in their order. Other
    // files can be read at the same time, so the first of them is not always the next one.
    const [first] = edits;
    const start = first?.type === "insert" ? Number(first.feature.id) : 0;
    const { changed } = await this.store.edit(edits);
    for (const [index, { bbox }] of changed.entries()) {
      this.#boxes[start + index] = bbox;
      this.#box = union(this.#box, bbox);
    }
  }

  #featuresOf(node: number): readonly number[] {
    const found: number[] = [];
    let at = this.#firstOf.get(node) ?? this.#drawn.length;
    while (this.#drawn[at]?.node === node) {
      found.push(at);
      at += 1;
    }
    return found;
  }

  #overlay(
    parent: TreeNode,
    feature: GroundOverlay,
    geometry: Geometry | null,
    visible: boolean,
    resolve: (href: string) => string,
  ): void {
    const name = feature.name?.trim() || "GroundOverlay";
    const found = overlayOf(this.tree.size, feature, geometry);
    if (found === undefined) {
      this.tree.add(parent, { name, kind: "other" });
      return;
    }
    const overlay = { ...found, href: found.href && resolve(found.href) };
    this.tree.add(parent, { name, kind: "overlay", shown: visible });
    this.#overlays.set(overlay.node, overlay);
    if (visible) {
      this.#box = union(this.#box, overlay.bbox);
    } else {
      this.#hiddenBox = union(this.#hiddenBox, overlay.bbox);
    }
  }

  #link(parent: TreeNode, feature: NetworkLink, visible: boolean, origin: Origin): void {
    const { name = "", open = false, Region } = feature;
    const title = name.trim() || "NetworkLink";
    const href = hrefOf(feature);
    if (!this.#followsLinks || href === "") {
      this.tree.add(parent, { name: title, kind: "other" });
      return;
    }
    // Files that are split into thousands say with regions which of them are needed.
    const shown = visible && Region === undefined;
    const link = { kind: "folder", container: true, isLink: true } as const;
    this.#links.add(this.tree.add(parent, { ...link, name: title, open, shown }), href, origin);
  }

  #placemark(
    parent: TreeNode,
    feature: KmlFeature,
    { geometry, properties }: Parameters<KmlSink<TreeNode>["placemark"]>[2],
    visible: boolean,
  ): TreeNode {
    const shapes = shapesOf(geometry);
    const kind = shapes[0]?.kind ?? "other";
    const data = this.#fields.read(feature, timesOf(properties));
    const title = titleOf(feature.name, data, this.tree.root.shapes + 1);
    const node = this.tree.add(parent, { name: title, kind, shown: visible });
    const { description = null } = feature;
    const values = { ...data, node: node.id, name: title, description };
    for (const [index, shape] of shapes.entries()) {
      const id = this.#drawn.length;
      if (index === 0) {
        this.#firstOf.set(node.id, id);
      }
      this.#drawn.push({ node: node.id, kind: shape.kind });
      this.#added.push({
        type: "insert",
        layer: this.name,
        feature: { id: `${id}`, geometry: shape.geometry, properties: values },
      });
    }
    return node;
  }
}
