import type { LayerPlugin, MapLayer, PluginImage, RenderRequest } from "@map-worker/core/plugin";

/** A plugin without features. */
export default class Plain implements LayerPlugin {
  layers(): readonly MapLayer[] {
    return [{ name: "plain", crs: ["EPSG:3857"] }];
  }

  render({ width, height }: RenderRequest): PluginImage {
    return new OffscreenCanvas(width, height);
  }
}
