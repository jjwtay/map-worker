/** The charts of one track, with what is under the pointer. */
import type { GpxProfile } from "@map-worker/gpx";

import { type Chart, chartOf, MARGIN, type Series } from "./chart.js";
import { element } from "../../../../../examples/shared/page/index.js";
import { beats, kilometers, meters, timeOf } from "./format.js";

/** How many rows the table has at the most. */
const ROWS = 25;
const HEIGHT = 110;

export interface PanelActions {
  /** Gets a place of the track that is pointed at, or none. */
  readonly onPoint: (place: readonly [longitude: number, latitude: number] | undefined) => void;
  readonly onClose: () => void;
}

function seriesOf({ elevation, heartRate }: GpxProfile): readonly Series[] {
  return [
    { title: "Elevation", name: "elevation", values: elevation, format: meters },
    { title: "Heart rate", name: "heart-rate", values: heartRate, format: beats },
  ].flatMap(({ values, ...others }) => (values === undefined ? [] : [{ values, ...others }]));
}

function show(value: number | undefined, format: (value: number) => string): string {
  return value === undefined || Number.isNaN(value) ? "–" : format(value);
}

/** What there is to say about a position, each with its name. */
function valuesAt(
  { distance, time }: GpxProfile,
  series: readonly Series[],
  index: number,
): readonly (readonly [name: string, value: string])[] {
  return [
    ["Distance", show(distance[index], kilometers)],
    ...series.map(({ title, values, format }) => [title, show(values[index], format)] as const),
    ...(time === undefined ? [] : [["Time", show(time[index], timeOf)] as const]),
  ];
}

function tableOf(profile: GpxProfile, series: readonly Series[]): HTMLDetailsElement {
  const count = profile.distance.length;
  const rows = Math.min(ROWS, count);
  const all = Array.from({ length: rows }, (_, row) =>
    valuesAt(profile, series, Math.round((row * (count - 1)) / Math.max(1, rows - 1))),
  );
  const [first = []] = all;
  return element(
    "details",
    {},
    element("summary", {}, "As a table"),
    element(
      "table",
      {},
      element("tr", {}, ...first.map(([name]) => element("th", { scope: "col" }, name))),
      ...all.map((values) =>
        element("tr", {}, ...values.map(([, value]) => element("td", {}, value))),
      ),
    ),
  );
}

/** The place in a sorted list that is the nearest to a value. */
function nearest(list: Float64Array, value: number): number {
  let [low, high] = [0, list.length - 1];
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((list[middle] ?? 0) < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  const before = list[low - 1];
  return before !== undefined && value - before < (list[low] ?? 0) - value ? low - 1 : low;
}

export class ProfilePanel {
  readonly #section: HTMLElement;
  readonly #actions: PanelActions;
  #stop: (() => void) | undefined;

  constructor(section: HTMLElement, actions: PanelActions) {
    this.#section = section;
    this.#actions = actions;
  }

  hide(): void {
    this.#stop?.();
    this.#stop = undefined;
    this.#section.hidden = true;
    this.#section.replaceChildren();
    this.#actions.onPoint(undefined);
  }

  show(title: string, profile: GpxProfile): void {
    this.hide();
    const series = seriesOf(profile);
    const plot = element("div", { className: "plot", tabIndex: 0 });
    plot.setAttribute("role", "group");
    plot.setAttribute("aria-label", "Charts. The arrow keys go along the track.");
    const tip = element("div", { className: "tip", hidden: true });
    tip.setAttribute("aria-live", "polite");
    const close = element("button", { type: "button", onclick: this.#actions.onClose }, "Close");
    this.#section.append(
      element("header", {}, element("h2", {}, title), close),
      ...(series.length === 0
        ? [element("p", { className: "hint" }, "The file has no elevation and no heart rate here.")]
        : [plot, tableOf(profile, series)]),
    );
    this.#section.hidden = false;
    if (series.length > 0) {
      this.#fill(plot, tip, profile, series);
    }
  }

  /** Draws the charts, again when there is another width, and follows the pointer. */
  #fill(plot: HTMLElement, tip: HTMLElement, profile: GpxProfile, series: readonly Series[]): void {
    const { distance, starts, longitude, latitude } = profile;
    let charts: readonly Chart[] = [];
    let current: number | undefined;
    const point = (index: number | undefined): void => {
      current = index;
      for (const chart of charts) {
        chart.mark(index);
      }
      tip.hidden = index === undefined;
      if (index === undefined) {
        this.#actions.onPoint(undefined);
        return;
      }
      tip.replaceChildren(
        ...valuesAt(profile, series, index).map(([name, value]) =>
          element("div", {}, element("strong", {}, value), ` ${name}`),
        ),
      );
      const share = (distance[index] ?? 0) / Math.max(distance.at(-1) ?? 0, 1);
      const x = MARGIN.left + share * (plot.clientWidth - MARGIN.left - MARGIN.right);
      // On the side where there is more room.
      tip.style.left = share < 0.5 ? `${x + 10}px` : "";
      tip.style.right = share < 0.5 ? "" : `${plot.clientWidth - x + 10}px`;
      this.#actions.onPoint([longitude[index] ?? 0, latitude[index] ?? 0]);
    };
    const draw = (): void => {
      const size = { width: Math.max(plot.clientWidth, 200), height: HEIGHT };
      charts = series.map((one) => chartOf(one, distance, starts, size));
      plot.replaceChildren(
        ...charts.flatMap((chart, index) => [
          element("h3", {}, series[index]?.title ?? ""),
          chart.element,
        ]),
        tip,
      );
      point(current);
    };
    plot.addEventListener("pointermove", ({ clientX }) => {
      const { left } = plot.getBoundingClientRect();
      const share =
        (clientX - left - MARGIN.left) / (plot.clientWidth - MARGIN.left - MARGIN.right);
      point(nearest(distance, share * (distance.at(-1) ?? 0)));
    });
    plot.addEventListener("pointerleave", () => point(undefined));
    plot.addEventListener("blur", () => point(undefined));
    plot.addEventListener("keydown", ({ key }) => {
      const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
      if (step !== 0) {
        const far = step * Math.ceil(distance.length / 100);
        point(Math.max(0, Math.min(distance.length - 1, (current ?? 0) + far)));
      }
    });
    draw();
    let { clientWidth: width } = plot;
    let frame = 0;
    const resizes = new ResizeObserver(() => {
      if (plot.clientWidth !== width) {
        width = plot.clientWidth;
        cancelAnimationFrame(frame);
        // Not at once, since a new height would call this again.
        frame = requestAnimationFrame(draw);
      }
    });
    resizes.observe(plot);
    this.#stop = () => {
      resizes.disconnect();
      cancelAnimationFrame(frame);
    };
  }
}
