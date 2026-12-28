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
import { isSame, type Link, Links, type NewLink } from "./links.js";
import { Origin } from "./origin.js";
import {
  type GroundOverlay,
  type KmlFeature,
  type NetworkLink,
  type Overlay,
  overlayOf,
} from "./overlay.js";
import { type Archive, archiveLookup, Archives } from "./archives.js";
import { FileImages } from "./file-images.js";
import { type Control, linkOf, refreshOf } from "./refresh-times.js";
import { titleOf } from "./title.js";
import { match } from "./tree-match.js";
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

/** What is known of a document, besides what is in it. The file itself is one, and each link has one. */
interface Part {
  /** What could not be read. */
  problems: number;
  missingStyles: number;
  /** How many shapes the file had before it, for the numbers of placemarks without a name. */
  readonly shapesBefore: number;
  /** The number of its archive, when it is one. */
  archive?: number;
}

/** A new version of the document of a link, which is not in the file yet. */
interface Draft {
  readonly root: TreeNode;
  readonly part: Part;
  readonly added: InsertedFeature[];
  readonly overlays: Overlay[];
  readonly links: Map<TreeNode, NewLink>;
  archive?: Archive;
}

type InsertedFeature = Extract<FeatureEdit, { readonly type: "insert" }>;

/** A node, and all that is in it. */
function* allIn(node: TreeNode): Generator<TreeNode, void, undefined> {
  yield node;
  for (const child of node.children ?? []) {
    yield* allIn(child);
  }
}

const hrefOf = (link: NetworkLink): string => linkOf(link)?.href?.trim() ?? "";

/** The most bytes of a linked KML file in an archive, unpacked from it: 1.5 GB. */
const MAX_KML_BYTES = 1_500_000_000;

export class LoadedFile {
  readonly name: string;
  readonly tree: KmlTree;
  readonly store: MemoryStore;
  readonly #fields: Fields;
  /** The documents, by the nodes that have what is in them. */
  readonly #parts = new Map<TreeNode, Part>();
  /** The document that a piece is being read of. */
  #reading: Part | undefined;
  /** New versions take their place one after another. */
  #replacing: Promise<unknown> = Promise.resolve();
  readonly #archives = new Archives();
  readonly #links: Links;
  readonly #followsLinks: boolean;
  #onPiece = (): void => {};
  #onLinks: (hasEnded: boolean) => void = () => {};
  /** The features of the piece that is being read. */
  #added: InsertedFeature[] = [];
  /** The box of each feature that is in the store, by the number in its id. */
  readonly #boxes: (BoundingBox | undefined)[] = [];
  readonly #looks = new Looks();
  /** The number of its look, and of the highlighted one, by the number in the id of a feature. */
  readonly #normal: (number | undefined)[] = [];
  readonly #highlight: (number | undefined)[] = [];
  /** Those that are gone leave their places empty, here and above. */
  readonly #drawn: (Drawn | undefined)[] = [];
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
      if (this.#reading !== undefined) {
        this.#reading.problems += 1;
      }
    });
    this.tree = new KmlTree(title);
    this.#web = web;
    const base = typeof data === "string" ? data : undefined;
    this.#fileImages = new FileImages(web, images, base, this.#loading.signal, this.#archives);
    this.#followsLinks = followsLinks;
    this.#links = new Links(
      async (link, stopping) => this.#follow(link, stopping),
      (hasEnded) => this.#onLinks(hasEnded),
    );
    this.store = new MemoryStore([{ name: this.name, fields: FIRST_FIELDS, features: [] }]);
  }

  get status(): KmlStatus {
    // Files that are linked can have problems long after the file itself is loaded.
    if (this.#status.type !== "loaded") {
      return this.#status;
    }
    let [problems, missingStyles] = [0, 0];
    for (const part of this.#parts.values()) {
      problems += part.problems;
      missingStyles += part.missingStyles;
    }
    return { ...this.#status, problems, missingStyles };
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
    this.#links.stop();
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
      const { signal } = this.#loading;
      const { origin } = await this.#read(source, this.tree.root, new Origin(base), signal, {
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
  async #follow({ node, from, state }: Link, signal: AbortSignal): Promise<Control> {
    const { href, origin } = from;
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
    const source = { name: this.name, data };
    // What it had before stays until all of the new version is there. It can also have a part of a
    // download that failed.
    if (state.type === "loaded" || node.children?.length !== 0) {
      const { control, draft } = await this.#draft(source, node, next, signal);
      const replacing = this.#replacing.then(async () => {
        signal.throwIfAborted();
        await this.#replace(node, draft);
      });
      this.#replacing = replacing.catch(() => {});
      try {
        await replacing;
      } catch (error) {
        this.#forget([...allIn(draft.root)]);
        throw error;
      }
      return control;
    }
    const { control } = await this.#read(source, node, next, signal);
    signal.throwIfAborted();
    KmlTree.linkLoaded(node);
    return control;
  }

  /** Reads a new version of a document, without a change to what the file has. */
  async #draft(
    source: KmlFile,
    node: TreeNode,
    from: Origin,
    signal: AbortSignal,
  ): Promise<{ readonly control: Control; readonly draft: Draft }> {
    const { shapesBefore = this.tree.root.shapes, archive } = this.#parts.get(node) ?? {};
    const draft: Draft = {
      root: KmlTree.draft(node.name),
      part: {
        problems: 0,
        missingStyles: 0,
        shapesBefore,
        ...(archive !== undefined && { archive }),
      },
      added: [],
      overlays: [],
      links: new Map(),
    };
    try {
      const { control } = await this.#read(source, draft.root, from, signal, {}, draft);
      return { control, draft };
    } catch (error) {
      this.#forget([...allIn(draft.root)]);
      throw error;
    }
  }

  /** Puts a new version of a document in the place of the one from before. */
  async #replace(node: TreeNode, draft: Draft): Promise<void> {
    const found = match(node, draft.root, (before, now) => {
      const [old, fresh] = [this.#links.get(before), draft.links.get(now)];
      return old === undefined && fresh === undefined
        ? undefined
        : old !== undefined && fresh !== undefined && isSame(old.from, fresh);
    });
    const ids = new Map([...found.before].map(([now, { id }]) => [now.id, id]));
    // Nothing may be added to what is taken away from here on.
    for (const old of found.old) {
      this.#links.remove(old);
    }
    const gone = found.old.flatMap(({ id }) => this.#featuresOf(id));
    const { changed } = await this.store.edit([
      ...gone.map((id) => ({ type: "delete", layer: this.name, id: `${id}` }) as const),
      ...draft.added.map((edit) => {
        const { node: id } = edit.feature.properties;
        const properties = { ...edit.feature.properties, node: ids.get(Number(id)) ?? Number(id) };
        return { ...edit, feature: { ...edit.feature, properties } };
      }),
    ]);
    // From here on all is done in one go, so that no image has only a part of it.
    const links = new Set(this.#hrefsOf(found.old));
    this.#forget(found.old);
    for (const [index, { feature }] of draft.added.entries()) {
      const id = Number(feature.id);
      const { node: own = -1, kind = "area" } = this.#drawn[id] ?? {};
      const final = ids.get(own) ?? own;
      this.#drawn[id] = { node: final, kind };
      if (this.#firstOf.get(own) === id) {
        this.#firstOf.delete(own);
        this.#firstOf.set(final, id);
      }
      // Each that is gone has one box, and so has each new one.
      this.#boxes[id] = changed[gone.length + index]?.bbox;
    }
    this.tree.replace(node, draft.root, found);
    for (const overlay of draft.overlays) {
      const final = ids.get(overlay.node) ?? overlay.node;
      this.#overlays.set(final, { ...overlay, node: final });
    }
    this.#sortOverlays();
    this.#findBox();
    this.#setPart(node, draft);
    const kept = new Map(found.kept.map(({ now, before }) => [now, before]));
    for (const [now, link] of draft.links) {
      const before = this.#links.get(kept.get(now) ?? now);
      if (before === undefined) {
        this.#links.add(now, link);
      } else {
        this.#links.renew(before, link);
      }
    }
    // An overlay often has the same address each time, as an image of the weather does.
    for (const { href } of draft.overlays) {
      if (href !== undefined && links.has(href)) {
        this.#fileImages.refresh(href, () => this.#onLinks(true));
      }
    }
    const needed = [...this.#overlays.values(), ...this.icons.values()];
    this.#fileImages.keep(new Set(needed.flatMap(({ href }) => href ?? [])));
  }

  #setPart(node: TreeNode, { part, archive }: Draft): void {
    this.#parts.set(node, part);
    if (part.archive !== undefined && archive !== undefined) {
      this.#archives.set(part.archive, archive);
    }
  }

  /** The images of the overlays among some nodes. */
  #hrefsOf(nodes: Iterable<Pick<TreeNode, "id">>): readonly string[] {
    return [...nodes].flatMap(({ id }) => this.#overlays.get(id)?.href ?? []);
  }

  /** Forgets all that is known of nodes which are gone, but for their features in the store. */
  #forget(nodes: readonly TreeNode[]): void {
    for (const node of nodes) {
      for (const feature of this.#featuresOf(node.id)) {
        this.#drawn[feature] = undefined;
        this.#boxes[feature] = undefined;
        this.#normal[feature] = undefined;
        this.#highlight[feature] = undefined;
      }
      this.#firstOf.delete(node.id);
      this.#overlays.delete(node.id);
      const { archive } = this.#parts.get(node) ?? {};
      if (archive !== undefined) {
        this.#archives.delete(archive);
      }
      this.#parts.delete(node);
    }
    this.tree.forget(nodes);
  }

  /** Finds the box around all that there is, which can be smaller than before. */
  #findBox(): void {
    this.#box = this.#boxes.reduce(union, undefined);
    this.#hiddenBox = undefined;
    for (const { node, bbox } of this.#overlays.values()) {
      if (this.tree.get(node)?.shown === 1) {
        this.#box = union(this.#box, bbox);
      } else {
        this.#hiddenBox = union(this.#hiddenBox, bbox);
      }
    }
  }

  #sortOverlays(): void {
    // The sort is stable, so of those with the same order the first in the file is the lowest.
    this.#overlays = new Map([...this.#overlays].toSorted(([, a], [, b]) => a.order - b.order));
  }

  /**
   * Reads a document into a node, and gives where it is from, which can be in an archive.
   *
   * @param draft - Where to put what is in it, when it is not to be in the file yet.
   */
  async #read(
    source: KmlFile,
    root: TreeNode,
    from: Origin,
    signal: AbortSignal,
    { total, bytes }: Partial<Pick<KmlSink<TreeNode>, "total" | "bytes">> = {},
    draft?: Draft,
  ): Promise<{ readonly origin: Origin; readonly control: Control }> {
    const { tree } = this;
    let origin = from;
    const shapesBefore = tree.root.shapes;
    const part = draft?.part ?? { problems: 0, missingStyles: 0, shapesBefore };
    if (draft === undefined) {
      this.#parts.set(root, part);
    }
    // The links of the file itself stay as they are, for messages.
    const resolve = (href: string): string => (from.level === 0 ? href : origin.resolve(href));
    // The link can be hidden while its file is loading.
    const isShown = (visible: boolean): boolean => visible && root.link?.isShown !== false;
    const sink: KmlSink<TreeNode> = {
      root,
      piece: (outermost) => {
        this.#reading = part;
        this.#fields.addSchemas(outermost);
      },
      container: (parent, { name = "", open = false }) =>
        tree.add(parent, { name: name.trim() || "Folder", kind: "folder", container: true, open }),
      placemark: (parent, feature, content, visible) =>
        this.#placemark(
          parent,
          feature,
          content,
          isShown(visible),
          draft === undefined ? tree.root.shapes : part.shapesBefore + root.shapes,
        ),
      overlay: (parent, feature, geometry, visible) => {
        const overlay = this.#overlay(parent, feature, geometry, isShown(visible), resolve);
        if (overlay !== undefined && draft !== undefined) {
          draft.overlays.push(overlay);
        } else if (overlay !== undefined) {
          this.#placeOverlay(overlay, isShown(visible));
        }
      },
      archive: (archive) => {
        part.archive ??= this.#archives.newNumber();
        if (draft === undefined) {
          this.#archives.set(part.archive, archive);
        } else {
          draft.archive = archive;
        }
        origin = from.inside(archive, Archives.addressOf(part.archive, archive));
      },
      link: (parent, feature, visible) => {
        const node = this.#link(parent, feature, isShown(visible));
        if (node !== undefined) {
          const link = { href: hrefOf(feature), origin, refresh: refreshOf(feature) };
          if (draft === undefined) {
            this.#links.add(node, link);
          } else {
            draft.links.set(node, link);
          }
        }
      },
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
        part.problems += 1;
      },
      missingStyle: () => {
        part.missingStyles += 1;
      },
      total: total ?? (() => {}),
      bytes: bytes ?? (() => {}),
      pieceDone: async () => {
        if (draft === undefined) {
          await this.#keep();
          this.#onPiece();
          return;
        }
        for (const edit of this.#added) {
          draft.added.push(edit);
        }
        this.#added = [];
        // The fields can be there before the features are.
        this.store.addFields(this.name, this.#fields.takeAdded());
      },
    };
    const control = await new KmlReader(sink, this.#web).read(source, signal, {
      within: from.archive,
      isAgain: draft !== undefined,
    });
    this.#sortOverlays();
    return { origin, control };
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
    const link = this.#links.get(node)?.state;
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
    const start = Number(first?.feature.id ?? 0);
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
  ): Overlay | undefined {
    const name = feature.name?.trim() || "GroundOverlay";
    const found = overlayOf(this.tree.size, feature, geometry);
    if (found === undefined) {
      this.tree.add(parent, { name, kind: "other" });
      return undefined;
    }
    this.tree.add(parent, { name, kind: "overlay", shown: visible });
    return { ...found, href: found.href && resolve(found.href) };
  }

  #placeOverlay(overlay: Overlay, visible: boolean): void {
    this.#overlays.set(overlay.node, overlay);
    if (visible) {
      this.#box = union(this.#box, overlay.bbox);
    } else {
      this.#hiddenBox = union(this.#hiddenBox, overlay.bbox);
    }
  }

  /** Adds the node of a link, and gives it when the link is one that can be followed. */
  #link(parent: TreeNode, feature: NetworkLink, visible: boolean): TreeNode | undefined {
    const { name = "", open = false, Region } = feature;
    const title = name.trim() || "NetworkLink";
    if (!this.#followsLinks || hrefOf(feature) === "") {
      this.tree.add(parent, { name: title, kind: "other" });
      return undefined;
    }
    // Files that are split into thousands say with regions which of them are needed.
    const shown = visible && Region === undefined;
    const link = { kind: "folder", container: true, isLink: true } as const;
    return this.tree.add(parent, { ...link, name: title, open, shown });
  }

  #placemark(
    parent: TreeNode,
    feature: KmlFeature,
    { geometry, properties }: Parameters<KmlSink<TreeNode>["placemark"]>[2],
    visible: boolean,
    shapesBefore: number,
  ): TreeNode {
    const shapes = shapesOf(geometry);
    const kind = shapes[0]?.kind ?? "other";
    const data = this.#fields.read(feature, timesOf(properties));
    const title = titleOf(feature.name, data, shapesBefore + 1);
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
