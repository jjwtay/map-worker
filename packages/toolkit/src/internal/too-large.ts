/** Is thrown for a file with more bytes than the option `maxBytes` of a plugin allows. */
export class TooLarge extends Error {
  override readonly name = "TooLarge";

  /** @param maxBytes - The most bytes that it can have. */
  constructor(maxBytes: number) {
    const most = maxBytes.toLocaleString("en");
    super(`There are more than ${most} bytes, which is the "maxBytes" of the plugin`);
  }
}
