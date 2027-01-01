import type {
  LabelRequest,
  PlacedLabel,
  PluginFactory,
  RenderRequest,
} from "@map-worker/core/plugin";
import type { TextsContract } from "./texts-contract.js";

const LOOK = {
  font: "600 11px Helvetica, Arial, sans-serif",
  lineHeight: 13,
  color: "#333333",
  halo: { color: "#ffffff", width: 3 },
} as const;

/** One that is drawn at its second place, and one without room. */
const TEXTS: readonly PlacedLabel[] = [
  {
    ...LOOK,
    id: "bern",
    text: "Bern",
    size: { width: 30, height: 16 },
    order: 0,
    spots: [
      { at: [7.4, 46.9], x: 20, y: 0 },
      { at: [7.4, 46.9], x: -20, y: 0 },
    ],
    chosen: 1,
  },
  {
    ...LOOK,
    id: "köniz",
    text: "Köniz",
    size: { width: 34, height: 16 },
    order: 1,
    spots: [{ at: [7.4, 46.9], x: 22, y: 0 }],
  },
];

/** Is red with its texts and blue without them, and says what it was asked. */
const texts: PluginFactory<TextsContract> = (_host, { name, behavior = "answer" }) => {
  const drawn: RenderRequest[] = [];
  const asked: LabelRequest[] = [];
  let aborted = 0;
  return {
    layers: () => [
      {
        name,
        crs: ["EPSG:3857"],
        queryable: true,
        styles: [{ name: "day", title: "Day" }],
      },
    ],
    render: (request) => {
      drawn.push(request);
      const { width, height, labels = true } = request;
      const canvas = new OffscreenCanvas(width, height);
      const context = canvas.getContext("2d");
      if (context !== null) {
        context.fillStyle = labels ? "#f00" : "#00f";
        context.fillRect(0, 0, width, height);
      }
      return canvas;
    },
    infoFormats: ["application/x-seen"],
    featureInfo: (request) => request,
    ...(behavior !== "none" && {
      async labels(request: LabelRequest, signal: AbortSignal) {
        asked.push(request);
        signal.addEventListener("abort", () => (aborted += 1));
        if (behavior === "throw") throw new Error("no idea");
        if (behavior === "hang") await new Promise(() => {});
        if (behavior === "empty") return [];
        return behavior === "uncloneable"
          ? TEXTS.map((text) => ({ ...text, run: () => 1 }))
          : TEXTS;
      },
    }),
    onRequest: () => ({ drawn, asked, aborted }),
  };
};

export default texts;
