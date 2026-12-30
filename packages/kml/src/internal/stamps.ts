/** Each icon in its size, color and direction, ready to be drawn. */
import { type DrawingView, northOf, walkWkb } from "@map-worker/toolkit/drawing";
import type { Shape } from "@map-worker/toolkit/store";

import { type Stamp, type StampAt, stampOf } from "./icon-drawing.js";
import type { Icon } from "./icon.js";
import type { Images } from "./images.js";
import type { LoadedFile } from "./loaded-file.js";

/** How many stamps are kept of one icon. It has several where north is not up. */
const MOST = 100;

export class Stamps {
  readonly #images: Images;
  /** By the pixels that one of the page has, and where north is. */
  readonly #all = new WeakMap<Icon, Map<string, Stamp>>();

  constructor(images: Images) {
    this.#images = images;
  }

  /**
   * The icons that some shapes need, by the numbers of their looks, as far as their images are there.
   *
   * @param onDone - Is called when an image is there that was not.
   */
  async of(
    file: LoadedFile,
    shapes: readonly Shape[],
    view: DrawingView,
    onDone: () => void,
  ): Promise<ReadonlyMap<number, StampAt>> {
    const byRule = new Map<number, Shape[]>();
    for (const shape of shapes) {
      const { rule = -1 } = shape;
      const same = byRule.get(rule);
      if (same === undefined) {
        byRule.set(rule, [shape]);
      } else {
        same.push(shape);
      }
    }
    const northAt = northOf(view);
    const stamps = new Map<number, StampAt>();
    for (const [rule, points] of byRule) {
      const icon = file.icons.get(rule);
      const found = icon && file.images.get(icon.href, onDone);
      if (icon === undefined || found?.type !== "ready") {
        continue;
      }
      // An icon without a heading is no direction, and stays upright, as in Google Earth.
      const angleAt = (longitude: number, latitude: number): number =>
        icon.heading === 0 ? 0 : Math.round(northAt(longitude, latitude)) % 360;
      const angles = new Set(icon.heading === 0 ? [0] : []);
      for (const { wkb } of icon.heading === 0 ? [] : points) {
        const point = (x: number, y: number) => angles.add(angleAt(x, y));
        walkWkb(wkb, { point, begin: () => {}, lineTo: () => {}, close: () => {} });
      }
      const made = await this.#stampsFor(icon, angles, view.pixelRatio, found.blob).catch(
        (error: unknown) => file.images.failed(icon.href, error, onDone),
      );
      if (made) {
        stamps.set(rule, (longitude, latitude) => made.get(angleAt(longitude, latitude)));
      }
    }
    return stamps;
  }

  /** The stamps of an icon, by where north is. */
  async #stampsFor(
    icon: Icon,
    angles: ReadonlySet<number>,
    pixelRatio: number,
    blob: Blob,
  ): Promise<ReadonlyMap<number, Stamp>> {
    const kept = this.#all.get(icon) ?? new Map<string, Stamp>();
    this.#all.set(icon, kept);
    const stamps = new Map<number, Stamp>();
    const missing: number[] = [];
    for (const north of angles) {
      const stamp = kept.get(`${pixelRatio} ${north}`);
      if (stamp === undefined) {
        missing.push(north);
      } else {
        stamps.set(north, stamp);
      }
    }
    if (missing.length === 0) {
      return stamps;
    }
    if (kept.size + missing.length > MOST) {
      kept.clear();
    }
    await this.#images.use(blob, (picture) => {
      for (const north of missing) {
        const stamp = stampOf({ ...icon, heading: icon.heading + north }, picture, pixelRatio);
        stamps.set(north, stamp);
        kept.set(`${pixelRatio} ${north}`, stamp);
      }
    });
    return stamps;
  }
}
