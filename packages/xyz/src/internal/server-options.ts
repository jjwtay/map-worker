/** What the server has to know about the grid. */
export interface XyzServerOptions {
  /** The `id` of the grid. */
  readonly grid: string;
  /** Its coordinate reference system. */
  readonly crs: string;
}
