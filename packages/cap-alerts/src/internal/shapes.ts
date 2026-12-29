/** The shapes that an application has for the codes of areas. */
import type { ToGeoJsonOptions } from "@cap-alerts-ts/geojson";
import type { Web } from "@map-worker/toolkit/loading";

type ShapeOf = NonNullable<ToGeoJsonOptions["shapeOf"]>;
type Shape = NonNullable<ReturnType<ShapeOf>>;

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

/** Only looks at what tells it from other geometries: the file is the application's own. */
const isShape = (value: unknown): value is Shape =>
  isObject(value) &&
  (value["type"] === "Polygon" || value["type"] === "MultiPolygon") &&
  Array.isArray(value["coordinates"]);

/** The areas of a GeoJSON file, by the ids of its features. */
function read(json: string): ReadonlyMap<string, Shape> {
  const file: unknown = JSON.parse(json);
  const features = isObject(file) && Array.isArray(file["features"]) ? file["features"] : [];
  const shapes = new Map<string, Shape>();
  for (const feature of features as readonly unknown[]) {
    if (isObject(feature) && feature["id"] !== undefined && isShape(feature["geometry"])) {
      shapes.set(String(feature["id"]), feature["geometry"]);
    }
  }
  if (shapes.size === 0) {
    throw new Error("It has no features with an id and an area");
  }
  return shapes;
}

/** The shapes of the codes of one kind. The file is loaded when it is first needed. */
export class Shapes {
  readonly kind: string;
  readonly #url: string;
  readonly #web: Pick<Web, "bytes">;
  #shapes: ReadonlyMap<string, Shape> | undefined;

  constructor(kind: string, url: string, web: Pick<Web, "bytes">) {
    this.kind = kind;
    this.#url = url;
    this.#web = web;
  }

  /** @throws Error with a message for people, when the file cannot be loaded or read. */
  async load(signal: AbortSignal): Promise<void> {
    try {
      this.#shapes = read(new TextDecoder().decode(await this.#web.bytes(this.#url, signal)));
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      throw new Error(`The file with the shapes of ${this.kind} cannot be used: ${why}`, {
        cause: error,
      });
    }
  }

  readonly shapeOf: ShapeOf = ({ kind, code }) =>
    kind === this.kind ? this.#shapes?.get(code) : undefined;
}
