import type { Archive } from "./archives.js";
import type { Geometry } from "./geometry.js";
import type { KmlStyle } from "./kml-style.js";
import type { GroundOverlay, KmlFeature, NetworkLink } from "./overlay.js";

/** What takes what is in a file. `Node` is what it makes of a feature. */
export interface KmlSink<Node> {
  /** The one that all others are in. */
  readonly root: Node;
  /** Is called with the outermost feature of each piece, before all that is in it. */
  readonly piece: (root: KmlFeature) => void;
  readonly container: (parent: Node, feature: KmlFeature, visible: boolean) => Node;
  readonly placemark: (
    parent: Node,
    feature: KmlFeature,
    content: { readonly geometry: Geometry | null; readonly properties: object },
    visible: boolean,
  ) => Node;
  readonly overlay: (
    parent: Node,
    feature: GroundOverlay,
    geometry: Geometry | null,
    visible: boolean,
  ) => void;
  /** The file is an archive. This is called before all that is in it. */
  readonly archive: (archive: Archive) => void;
  readonly link: (parent: Node, feature: NetworkLink, visible: boolean) => void;
  /** What is not drawn, such as an overlay of the screen. */
  readonly other: (parent: Node, feature: KmlFeature) => void;
  /** The styles of a placemark, which can come long after it. */
  readonly styles: (node: Node, normal: KmlStyle, highlight: KmlStyle) => void;
  readonly problem: () => void;
  readonly missingStyle: () => void;
  /** Is called after each piece. */
  readonly pieceDone: () => Promise<void>;
  readonly total: (bytes: number | undefined) => void;
  readonly bytes: (count: number) => void;
}
