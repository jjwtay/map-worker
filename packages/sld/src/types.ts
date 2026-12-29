import type { NamedStyle } from "@map-worker/features";

/** Which styles of a document to give. */
export interface SldOptions {
  /**
   * The name of the layer in the document whose styles are wanted.
   *
   * @defaultValue None: those of all its layers.
   */
  readonly layer?: string;
}

/** What a document has for a layer. */
export interface SldStyles {
  /** For the `styles` of a layer. No two have the same name. */
  readonly styles: readonly NamedStyle[];
  /** What was left out, or is drawn in another way, for people. It is empty when all is as in the document. */
  readonly reports: readonly string[];
}
