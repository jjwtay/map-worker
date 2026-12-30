/** The features of a file, by the numbers in their ids: of which node they are, and how they look. */
import type { BoundingBox } from "@map-worker/core/plugin";

import type { KmlStyle, ShapeKind } from "./kml-style.js";
import { Looks } from "./looks.js";

/** One node can have an area, lines and points, each with a look of its own. */
interface Drawn {
  node: number;
  readonly kind: ShapeKind;
  /** Not there before it is in the store. */
  box: BoundingBox | undefined;
  /** The number of its look, and of the highlighted one. */
  look: number | undefined;
  highlight: number | undefined;
}

export class DrawnFeatures {
  readonly looks = new Looks();
  /** Those that are gone leave their places empty, so that no number is used again. */
  readonly #all: (Drawn | undefined)[] = [];
  /** The first feature of each node. Those of one node follow each other. */
  readonly #firstOf = new Map<number, number>();
  #count = 0;

  /** How many there are in the store. Each of those has a box. */
  get count(): number {
    return this.#count;
  }

  /** Adds one, and gives its number. */
  add(node: number, kind: ShapeKind): number {
    const feature = this.#all.length;
    if (!this.#firstOf.has(node)) {
      this.#firstOf.set(node, feature);
    }
    this.#all.push({ node, kind, box: undefined, look: undefined, highlight: undefined });
    return feature;
  }

  get(feature: number): Readonly<Drawn> | undefined {
    return this.#all[feature];
  }

  /** Those of a node. */
  of(node: number): readonly number[] {
    const found: number[] = [];
    let at = this.#firstOf.get(node) ?? this.#all.length;
    while (this.#all[at]?.node === node) {
      found.push(at);
      at += 1;
    }
    return found;
  }

  /** The first of a node, which stands for all of them. */
  firstOf(node: number): Readonly<Drawn> | undefined {
    return this.#all[this.#firstOf.get(node) ?? -1];
  }

  /** @param resolve - Gives the address of the image of an icon. */
  setStyles(
    node: number,
    { normal, highlight }: { readonly normal: KmlStyle; readonly highlight: KmlStyle },
    resolve: (href: string) => string,
  ): void {
    for (const feature of this.of(node)) {
      const drawn = this.#all[feature];
      if (drawn !== undefined) {
        drawn.look = this.looks.numberOf(normal, drawn.kind, node, resolve);
        drawn.highlight = this.looks.numberOf(highlight, drawn.kind, node, resolve);
      }
    }
  }

  setBox(feature: number, box: BoundingBox | undefined): void {
    const drawn = this.#all[feature];
    if (drawn !== undefined) {
      this.#count += Number(box !== undefined) - Number(drawn.box !== undefined);
      drawn.box = box;
    }
  }

  /** Makes a feature one of another node, which has none of its own. */
  moveTo(feature: number, node: number): void {
    const drawn = this.#all[feature];
    if (drawn === undefined) {
      return;
    }
    if (this.#firstOf.get(drawn.node) === feature) {
      this.#firstOf.delete(drawn.node);
      this.#firstOf.set(node, feature);
    }
    drawn.node = node;
  }

  /** Forgets those of a node. */
  forget(node: number): void {
    for (const feature of this.of(node)) {
      this.setBox(feature, undefined);
      this.#all[feature] = undefined;
    }
    this.#firstOf.delete(node);
  }

  *boxes(): Generator<BoundingBox | undefined, void, undefined> {
    for (const drawn of this.#all) {
      yield drawn?.box;
    }
  }
}
