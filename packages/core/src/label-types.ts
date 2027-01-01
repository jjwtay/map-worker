/** The types of the texts of a map as data, for an application that places them on its own. */

/** A place for a text: where its middle is. */
export interface LabelSpot {
  /** In degrees of longitude and latitude, so that it stays right when the map moves. */
  readonly at: readonly [longitude: number, latitude: number];
  /** So many pixels of the page to the right of it. */
  readonly x: number;
  /** So many pixels of the page below it. */
  readonly y: number;
}

/** A text on a map, with all that is needed to draw it, and to find another place for it. */
export interface PlacedLabel {
  /** That of its feature, as clicks and WFS have it. */
  readonly id: string;
  /** The text. Its lines have a `\n` between them, and each is centered. */
  readonly text: string;
  /** The font, as CSS and a canvas have it. Its size is in pixels of the page. */
  readonly font: string;
  /** From one line to the next, in pixels of the page. */
  readonly lineHeight: number;
  /** The color of the letters, as CSS writes it. */
  readonly color: string;
  /**
   * The edge around the letters, which sets them off from the map. It is a line below them with round
   * corners, as `lineJoin` of a canvas has them. Without it, there is none.
   */
  readonly halo?: {
    /** As CSS writes it. */
    readonly color: string;
    /** That of the line, in pixels of the page. Half of it is seen. */
    readonly width: number;
  };
  /** The size of the whole text with its edge, in pixels of the page. */
  readonly size: {
    /** From left to right. */
    readonly width: number;
    /** From top to bottom. */
    readonly height: number;
  };
  /** Which text of a layer goes first when there is no room for all: the one with the lower order. */
  readonly order: number;
  /** Where it can go at this scale when there are no other texts, the best first. */
  readonly spots: readonly LabelSpot[];
  /** Which of the `spots` it has in an image. Without it, there was no room, and it is not drawn. */
  readonly chosen?: number;
}

/** A text on a map, and which layer it is of. */
export interface LayerLabel extends PlacedLabel {
  /** The name of the layer, as it was asked for. */
  readonly layer: string;
}
