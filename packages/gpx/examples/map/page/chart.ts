/** One value along a track, as a line over an area. */
import { svg } from "../../../../../examples/shared/page/index.js";

export interface Series {
  readonly title: string;
  /** The class that has its color. */
  readonly name: string;
  readonly values: Float32Array;
  readonly format: (value: number) => string;
}

export interface ChartSize {
  readonly width: number;
  readonly height: number;
}

export interface Chart {
  readonly element: SVGSVGElement;
  /** Marks a position by its place in the lists, or none. */
  readonly mark: (index: number | undefined) => void;
}

/** Room around the plot for the labels, in pixels. */
export const MARGIN = { left: 56, right: 14, top: 8, bottom: 20 } as const;
const MARKER = 4;

/** Round numbers from `low` to `high`, some `count` of them. */
function ticks(low: number, high: number, count: number): readonly number[] {
  const rough = (high - low) / count || 1;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((times) => times * power).find((one) => one >= rough) ?? rough;
  const first = Math.ceil(low / step);
  return Array.from({ length: Math.max(0, Math.floor(high / step) - first + 1) }, (_, i) => {
    return (first + i) * step;
  });
}

/** The lines that can be drawn: a new one begins where nothing was recorded, or has no value. */
function runsOf(values: Float32Array, starts: Uint32Array): readonly (readonly number[])[] {
  const first = new Set(starts);
  const runs: number[][] = [];
  let run: number[] | undefined;
  for (const [index, value] of values.entries()) {
    if (Number.isNaN(value)) {
      run = undefined;
    } else if (run === undefined || first.has(index)) {
      run = [index];
      runs.push(run);
    } else {
      run.push(index);
    }
  }
  return runs;
}

/**
 * Draws a chart.
 *
 * @param distance - How far each value is along the track, in meters.
 * @param starts - Where each segment begins.
 */
export function chartOf(
  { title, name, values, format }: Series,
  distance: Float64Array,
  starts: Uint32Array,
  { width, height }: ChartSize,
): Chart {
  const real = values.filter((value) => !Number.isNaN(value));
  const [lowest, highest] = [Math.min(...real), Math.max(...real)];
  // Flat ground should not look like mountains.
  const room = Math.max((highest - lowest) * 0.08, 5);
  const [low, high] = [lowest - room, highest + room];
  const last = Math.max(distance.at(-1) ?? 0, 1);
  const [right, bottom] = [width - MARGIN.right, height - MARGIN.bottom];
  const xOf = (meters: number) => MARGIN.left + (meters / last) * (right - MARGIN.left);
  const yOf = (value: number) => bottom - ((value - low) / (high - low)) * (bottom - MARGIN.top);
  const pointOf = (index: number) =>
    `${xOf(distance[index] ?? 0).toFixed(1)} ${yOf(values[index] ?? 0).toFixed(1)}`;

  const chart = svg("svg", { class: `chart ${name}`, width, height, role: "img" });
  chart.setAttribute(
    "aria-label",
    `${title} along the track, from ${format(lowest)} to ${format(highest)}`,
  );
  for (const value of ticks(low, high, 3)) {
    const y = Math.round(yOf(value)) + 0.5;
    chart.append(
      svg("line", { class: "grid", x1: MARGIN.left, x2: right, y1: y, y2: y }),
      svg(
        "text",
        { class: "tick", x: MARGIN.left - 6, y: y + 4, "text-anchor": "end" },
        format(value),
      ),
    );
  }
  for (const value of ticks(0, last / 1000, Math.max(2, Math.floor(width / 110)))) {
    const x = xOf(value * 1000);
    const label = `${value.toLocaleString("en")}${value === 0 ? " km" : ""}`;
    chart.append(svg("text", { class: "tick", x, y: height - 5, "text-anchor": "middle" }, label));
  }
  for (const run of runsOf(values, starts)) {
    const line = run.map(pointOf).join("L");
    const [from = 0, to = 0] = [run.at(0), run.at(-1)];
    const [begin, end] = [xOf(distance[from] ?? 0), xOf(distance[to] ?? 0)];
    chart.append(
      svg("path", { class: "area", d: `M${begin} ${bottom}L${line}L${end} ${bottom}Z` }),
      svg("path", { class: "line", d: `M${line}` }),
    );
  }
  const axis = { class: "axis", x1: MARGIN.left, x2: right, y1: bottom + 0.5, y2: bottom + 0.5 };
  const hair = svg("line", { class: "hair", y1: MARGIN.top, y2: bottom });
  const dot = svg("circle", { class: "dot", r: MARKER });
  chart.append(svg("line", axis), hair, dot);

  const mark = (index: number | undefined): void => {
    const value = index === undefined ? Number.NaN : (values[index] ?? Number.NaN);
    const x = xOf(distance[index ?? 0] ?? 0);
    hair.setAttribute("x1", String(x));
    hair.setAttribute("x2", String(x));
    hair.style.display = index === undefined ? "none" : "";
    dot.style.display = Number.isNaN(value) ? "none" : "";
    if (!Number.isNaN(value)) {
      dot.setAttribute("cx", String(x));
      dot.setAttribute("cy", String(yOf(value)));
    }
  };
  mark(undefined);
  return { element: chart, mark };
}
