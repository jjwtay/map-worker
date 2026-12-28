import type { CacheConfig } from "./messages.js";
import { pageUrl } from "./page-url.js";

/** Where a worker keeps finished images: in the cache of this package, or in one of your own. */
export type ImageCacheOptions =
  | {
      /**
       * How much memory the images can take. When it is full, those are dropped that were used
       * longest ago. An image takes 4 bytes for each pixel, or its size as a `Blob`.
       *
       * @defaultValue 256 MiB: about 1000 images of 256 × 256, or 32 of 1920 × 1080.
       */
      readonly maxBytes?: number;
      /**
       * How much of it the images can take that were drawn ahead and not asked for yet. When they
       * take more, the oldest of them are dropped. Protocols only draw ahead when they are told to.
       *
       * @defaultValue A quarter of `maxBytes`.
       */
      readonly maxAheadBytes?: number;
    }
  | {
      /**
       * The URL of a module whose default export is a class that implements `ImageCache` of
       * `@map-worker/core/plugin`, or a function that makes one. It is relative to the page, and
       * runs with its rights.
       */
      readonly url: string | URL;
      /** What it gets as its options. It is copied to the worker. */
      readonly options?: unknown;
    };

const DEFAULT_MAX_BYTES = 256 * 1024 * 1024;

export function cacheConfig(cache: ImageCacheOptions | false): CacheConfig {
  if (cache === false) {
    return false;
  }
  if ("url" in cache) {
    return { url: pageUrl(cache.url), options: cache.options };
  }
  const { maxBytes = DEFAULT_MAX_BYTES } = cache;
  if (!(maxBytes >= 0)) {
    throw new RangeError(`maxBytes has to be a number from 0, got ${maxBytes}`);
  }
  const { maxAheadBytes = maxBytes / 4 } = cache;
  if (!(maxAheadBytes >= 0 && maxAheadBytes <= maxBytes)) {
    const message = `maxAheadBytes has to be a number from 0 to maxBytes, got ${maxAheadBytes}`;
    throw new RangeError(message);
  }
  return { maxBytes, maxAheadBytes };
}
