/** Each icon in its size and color, ready to be drawn. */
import type { Shape } from "@map-worker/toolkit/store";

import { type Stamp, stampOf } from "./icon-drawing.js";
import type { Icon } from "./icon.js";
import type { Images } from "./images.js";
import type { LoadedFile } from "./loaded-file.js";

export class Stamps {
  readonly #images: Images;
  /** By the pixels that one of the page has. */
  readonly #all = new WeakMap<Icon, Map<number, Stamp>>();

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
    pixelRatio: number,
    onDone: () => void,
  ): Promise<ReadonlyMap<number, Stamp>> {
    const stamps = new Map<number, Stamp>();
    for (const rule of new Set(shapes.map(({ rule: number = -1 }) => number))) {
      const icon = file.icons.get(rule);
      const found = icon && file.images.get(icon.href, onDone);
      if (icon === undefined || found?.type !== "ready") {
        continue;
      }
      const byRatio = this.#all.get(icon) ?? new Map<number, Stamp>();
      this.#all.set(icon, byRatio);
      if (!byRatio.has(pixelRatio)) {
        await this.#images
          .use(found.blob, (picture) => byRatio.set(pixelRatio, stampOf(icon, picture, pixelRatio)))
          .catch((error: unknown) => file.images.failed(icon.href, error, onDone));
      }
      const stamp = byRatio.get(pixelRatio);
      if (stamp !== undefined) {
        stamps.set(rule, stamp);
      }
    }
    return stamps;
  }
}
