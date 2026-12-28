import type { CachedImage, ImageCache } from "../../cache-types.js";

/** Frees the memory of an image now, and not when it is collected. */
export function free({ image }: CachedImage): void {
  if (image instanceof ImageBitmap) {
    image.close();
  }
}

/**
 * Keeps images up to `maxBytes`, and drops what was used longest ago. Those that were drawn ahead
 * and not asked for yet take `maxAheadBytes` of it at most.
 */
export function lruCache(maxBytes: number, maxAheadBytes: number): ImageCache {
  // A Map has the order in which its keys were added, so the first was used longest ago.
  const images = new Map<string, CachedImage>();
  let bytes = 0;
  let aheadBytes = 0;
  const remove = (key: string): CachedImage | undefined => {
    const image = images.get(key);
    if (image !== undefined) {
      images.delete(key);
      bytes -= image.bytes;
      aheadBytes -= image.isAhead === true ? image.bytes : 0;
    }
    return image;
  };
  const drop = (key: string): void => {
    const image = remove(key);
    if (image !== undefined) {
      free(image);
    }
  };
  return {
    get(key) {
      const image = remove(key);
      if (image !== undefined) {
        // From now on it is an image like any other.
        images.set(key, { ...image, isAhead: false });
        bytes += image.bytes;
      }
      return image;
    },
    set(key, image) {
      drop(key);
      const isAhead = image.isAhead === true;
      if (image.bytes > (isAhead ? maxAheadBytes : maxBytes)) {
        free(image);
        return;
      }
      images.set(key, image);
      bytes += image.bytes;
      aheadBytes += isAhead ? image.bytes : 0;
      for (const [oldest, other] of images) {
        if (aheadBytes <= maxAheadBytes) {
          break;
        }
        if (other.isAhead === true) {
          drop(oldest);
        }
      }
      for (const oldest of images.keys()) {
        if (bytes <= maxBytes) {
          break;
        }
        drop(oldest);
      }
    },
    delete: remove,
    entries: () => images.entries(),
  };
}
