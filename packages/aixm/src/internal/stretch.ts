/** From when to when the state of a feature is the same. */
import { timeSlicesAt } from "@aixm-ts/parser/features";

import type { Member } from "./members.js";

/** From `from` on, and up to but without `until`, in milliseconds. */
export interface Stretch {
  readonly from: number;
  readonly until: number;
}

export const ALWAYS: Stretch = {
  from: Number.NEGATIVE_INFINITY,
  until: Number.POSITIVE_INFINITY,
};

/** The stretch where both are the same. */
export const overlap = (a: Stretch, b: Stretch): Stretch => ({
  from: Math.max(a.from, b.from),
  until: Math.min(a.until, b.until),
});

type Feature = NonNullable<Member["AbstractAIXMFeature"]>;

/** All texts of a `validTime`, which are its positions. */
function textsIn(value: unknown): readonly string[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  return Object.entries(value).flatMap(([name, inner]: [string, unknown]) =>
    name === "value" && typeof inner === "string" ? [inner.trim()] : textsIn(inner),
  );
}

/** All times when something could begin or end, the earliest first. */
function timesOf(features: readonly Feature[]): readonly number[] {
  const slices = features.flatMap((feature): readonly object[] => feature.timeSlice);
  const texts = slices
    .flatMap((property): readonly unknown[] => Object.values(property))
    .flatMap((slice) =>
      typeof slice === "object" && slice !== null && "validTime" in slice
        ? textsIn(slice.validTime)
        : [],
    );
  const times = texts.flatMap((text) => {
    // Without a zone, it is in UTC, as for the parser.
    const isLocal = text.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(text);
    const time = Date.parse(isLocal ? `${text}Z` : text);
    // An instant is over right after it.
    return Number.isNaN(time) ? [] : [time, time + 1];
  });
  return [...new Set(times)].toSorted((a, b) => a - b);
}

/** Finds the time around `date` when the same time slices are valid, and which member has the baseline. */
export function stretchOf(
  members: readonly Member[],
  date: Date,
): { readonly stretch: Stretch; readonly baseline: number } {
  const features = members.flatMap(({ AbstractAIXMFeature: feature }) => feature ?? []);
  const slicesAt = (time: number): readonly unknown[] => {
    const { baseline, tempDeltas } = timeSlicesAt(features, new Date(time));
    return [baseline, ...tempDeltas];
  };
  const now = date.getTime();
  try {
    const slices = slicesAt(now);
    const isOther = (time: number): boolean => {
      const others = slicesAt(time);
      return others.length !== slices.length || others.some((one, index) => one !== slices[index]);
    };
    const times = timesOf(features);
    const until = times.find((time) => time > now && isOther(time)) ?? ALWAYS.until;
    let { from } = ALWAYS;
    // The state begins with the earliest time before which there is no other.
    for (const time of times.toReversed().filter((one) => one <= now)) {
      if (isOther(time - 1)) {
        from = time;
        break;
      }
    }
    const [baseline] = slices;
    const index = members.findIndex(({ AbstractAIXMFeature: feature }) =>
      feature?.timeSlice.some((property) => Object.values(property).includes(baseline)),
    );
    return { stretch: { from, until }, baseline: Math.max(0, index) };
  } catch (error) {
    // The conversion reports a time that cannot be read.
    if (error instanceof RangeError) {
      return { stretch: ALWAYS, baseline: 0 };
    }
    throw error;
  }
}
