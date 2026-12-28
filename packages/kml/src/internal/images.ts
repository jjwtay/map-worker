/** The images of overlays, unpacked. An image takes 4 bytes for each pixel, so only some are kept. */

/** The most pixels of one image. A larger one is made smaller. */
const LARGEST = 4096 * 4096;
/** The most pixels of all images together: 256 MB. */
const ALL = 4 * LARGEST;

export type Picture = ImageBitmap | OffscreenCanvas;

async function unpack(blob: Blob): Promise<Picture> {
  const image = await createImageBitmap(blob).catch((error: unknown) => {
    throw new Error("The browser cannot read this image", { cause: error });
  });
  const pixels = image.width * image.height;
  if (pixels <= LARGEST) {
    return image;
  }
  const scale = Math.sqrt(LARGEST / pixels);
  const smaller = new OffscreenCanvas(
    Math.max(1, Math.floor(image.width * scale)),
    Math.max(1, Math.floor(image.height * scale)),
  );
  const context = smaller.getContext("2d");
  if (context === null) {
    throw new Error("The browser gives no canvas to draw on");
  }
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, smaller.width, smaller.height);
  image.close();
  return smaller;
}

export class Images {
  /** The one that was used last is at the end. */
  readonly #ready = new Map<Blob, Picture>();
  readonly #unpacking = new Map<Blob, Promise<void>>();

  /** Unpacks an image when that is needed, and draws with it. It may be gone after that. */
  async use(blob: Blob, draw: (picture: Picture) => void): Promise<void> {
    for (;;) {
      const picture = this.#ready.get(blob);
      if (picture !== undefined) {
        this.#ready.delete(blob);
        this.#ready.set(blob, picture);
        draw(picture);
        return;
      }
      // Another image can take its place before this goes on, so it looks again.
      await this.#unpack(blob);
    }
  }

  forget(blob: Blob): void {
    const picture = this.#ready.get(blob);
    this.#ready.delete(blob);
    if (picture !== undefined && "close" in picture) {
      picture.close();
    }
  }

  #unpack(blob: Blob): Promise<void> {
    const before = this.#unpacking.get(blob);
    if (before !== undefined) {
      return before;
    }
    const now = unpack(blob)
      .then((picture) => {
        this.#ready.set(blob, picture);
        this.#makeRoom();
      })
      .finally(() => this.#unpacking.delete(blob));
    this.#unpacking.set(blob, now);
    return now;
  }

  #makeRoom(): void {
    let pixels = 0;
    for (const [blob, { width, height }] of [...this.#ready].toReversed()) {
      pixels += width * height;
      // The newest one always stays.
      if (pixels > ALL && pixels > width * height) {
        this.forget(blob);
      }
    }
  }
}
