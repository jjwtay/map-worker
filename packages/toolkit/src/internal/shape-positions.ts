/** The positions of a shape in degrees: its points, or its lines, or the rings of its areas. */
export interface ShapePositions {
  /** The longitude and latitude of each position, one after the other. */
  readonly positions: Float64Array;
  /** The index of the first position of each line or ring. For points it is only a 0. */
  readonly parts: Uint32Array;
}
