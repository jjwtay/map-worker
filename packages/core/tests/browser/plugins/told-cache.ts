import type { CachedImage, ImageCache } from "@map-worker/core/plugin";

/** A cache that tells what it is used for. */
export default class ToldCache extends Map<string, CachedImage> implements ImageCache {
  readonly #tell: (what: string) => void;

  constructor({ channel }: { readonly channel: string }) {
    super();
    const { postMessage } = BroadcastChannel.prototype;
    this.#tell = postMessage.bind(new BroadcastChannel(channel));
    this.#tell("loaded");
  }

  override get(key: string): CachedImage | undefined {
    const image = super.get(key);
    this.#tell(`get ${image === undefined ? "nothing" : "image"}`);
    return image;
  }

  override set(key: string, image: CachedImage): this {
    this.#tell(`set${image.isAhead === true ? " ahead" : ""}`);
    return super.set(key, image);
  }
}
