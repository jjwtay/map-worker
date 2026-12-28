/** The one placemark that is selected: the only geometry that the page has. */
import type { FeatureStyle } from "@map-worker/features";
import type { WfsFeature } from "@map-worker/wfs";
import {
  CircleMarkerElement,
  type PaneElement,
  type PathElement,
  PolygonElement,
  PolylineElement,
} from "@mapez/leaflet-wc";

type Geometry = NonNullable<WfsFeature["geometry"]>;
type LatLngs = NonNullable<PolylineElement["latLngs"]>;

/** GeoJSON has the longitude first, and Leaflet the latitude. */
function flipped(coordinates: unknown): unknown {
  return Array.isArray(coordinates)
    ? typeof coordinates[0] === "number"
      ? [coordinates[1], coordinates[0]]
      : coordinates.map(flipped)
    : coordinates;
}

/** How it looks when the KML has no highlighted style of its own. */
const USUAL = { stroke: "#ffb703", fill: "#ffb70355" };

function elementsFor(geometry: Geometry, radius: number): readonly PathElement[] {
  switch (geometry.type) {
    case "Point":
    case "MultiPoint": {
      const points = geometry.type === "Point" ? [geometry.coordinates] : geometry.coordinates;
      return points.map(([longitude = 0, latitude = 0]) => {
        const circle = new CircleMarkerElement();
        circle.latLng = [latitude, longitude];
        circle.radius = radius;
        return circle;
      });
    }
    default: {
      const isArea = geometry.type === "Polygon" || geometry.type === "MultiPolygon";
      const path = isArea ? new PolygonElement() : new PolylineElement();
      path.latLngs = flipped(geometry.coordinates) as LatLngs;
      return [path];
    }
  }
}

export function showSelection(
  pane: PaneElement,
  features: readonly WfsFeature[],
  style: FeatureStyle = {},
): void {
  const { fill = USUAL.fill, stroke = USUAL.stroke, strokeWidth = 0, pointRadius = 5 } = style;
  const elements = features.flatMap(({ geometry }) =>
    geometry === null ? [] : elementsFor(geometry, pointRadius + 3),
  );
  for (const element of elements) {
    // It has to stand out from the shape under it, whatever the file says.
    element.color = stroke === "none" ? USUAL.stroke : stroke;
    element.weight = Math.max(4, strokeWidth);
    element.fillColor = fill;
    element.fillOpacity = 1;
    element.fill = fill !== "none" && !(element.constructor === PolylineElement);
    element.interactive = false;
  }
  pane.replaceChildren(...elements);
}
