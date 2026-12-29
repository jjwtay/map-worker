import { describe, expect, it } from "vitest";

import { profileOf } from "../src/internal/profile.ts";
import { type GpxFeature, readFeatures } from "../src/internal/read-features.ts";
import { at, gpxOf, route, segment, track, waypoint } from "./gpx-xml.ts";

async function read(xml: string, pieceLength?: number): Promise<GpxFeature> {
  const options = { file: "a", minElevationChange: 3, onProblem: () => {} };
  for await (const [first] of readFeatures([xml], {
    ...options,
    ...(pieceLength !== undefined && { pieceLength }),
  })) {
    if (first !== undefined) {
      return first;
    }
  }
  throw new Error("There is no feature");
}
async function profile(xml: string, most?: number) {
  const { recording } = await read(xml);
  if (recording === undefined) {
    throw new Error("There is no recording");
  }
  return profileOf(recording, most);
}

/** As Garmin writes it. */
const sensors = (hr: number | string, cad: number): string =>
  `<extensions><t:TrackPointExtension xmlns:t="http://www.garmin.com/xmlschemas/TrackPointExtension/v1">
  <t:atemp>21.5</t:atemp><t:hr>${hr}</t:hr><t:cad>${cad}</t:cad></t:TrackPointExtension></extensions>`;
const timeTag = (text: string): string => `<time>${text}</time>`;
const speed = (value: number): string => `<speed>${value}</speed>`;
const START = Date.UTC(2026, 4, 1);

describe("the profile of a track", () => {
  it("has the values at each position, and none that it does not have", async () => {
    const xml = gpxOf(
      track(
        "T",
        segment(
          [8, 0, at(0, 400) + sensors(100, 80)],
          [8.001, 0, at(10, 401.5) + sensors("high", 81)],
          [8.002, 0, sensors(120, 82)],
        ),
      ),
    );
    const { distance, ...others } = await profile(xml);
    expect(others).toEqual({
      positions: 3,
      starts: Uint32Array.of(0),
      longitude: Float64Array.of(8, 8.001, 8.002),
      latitude: Float64Array.of(0, 0, 0),
      time: Float64Array.of(START, START + 10_000, Number.NaN),
      elevation: Float32Array.of(400, 401.5, Number.NaN),
      heartRate: Float32Array.of(100, Number.NaN, 120),
      cadence: Float32Array.of(80, 81, 82),
      temperature: Float32Array.of(21.5, 21.5, 21.5),
    });
    expect([...distance].map(Math.round)).toEqual([0, 111, 222]);
  });

  it("has the distance of the track, without the way between its segments", async () => {
    const xml = gpxOf(
      track("T", segment([0, 0], [0.01, 0]), segment([5, 0], [5.01, 0], [5.02, 0])),
    );
    const { feature } = await read(xml);
    const { distance, starts, elevation, time } = await profile(xml);
    expect([...starts]).toEqual([0, 2]);
    expect(distance[2]).toBe(distance[1]);
    expect(distance.at(-1)).toBeCloseTo(Number(feature.properties["distance"]), 6);
    expect([elevation, time]).toEqual([undefined, undefined]);
  });

  it("reads times as GPX means them: without a zone they are UTC", async () => {
    const xml = gpxOf(
      track(
        "T",
        segment(
          [0, 0, timeTag("2026-05-01T00:00:00")],
          [1, 0, timeTag("2026-05-01T02:00:00.5+02:00")],
          [2, 0, timeTag("soon")],
          [3, 0, timeTag("2026")],
        ),
      ),
    );
    expect((await profile(xml)).time).toEqual(
      Float64Array.of(START, START + 500, Number.NaN, Number.NaN),
    );
  });

  it("is the same in pieces of any length", async () => {
    const xml = gpxOf(
      track("T", segment(...Array.from({ length: 40 }, (_, i) => [i, 0, at(i, i)] as const))),
    );
    expect((await read(xml, 1)).recording).toEqual((await read(xml)).recording);
  });

  it("has speeds of GPX 1.0, and is there for routes, but not for waypoints", async () => {
    const old = gpxOf(track("T", segment([0, 0, speed(3)], [1, 0, speed(4)])), "1.0");
    expect((await profile(old)).speed).toEqual(Float32Array.of(3, 4));
    expect((await profile(gpxOf(route("R", [0, 0], [1, 1])))).positions).toBe(2);
    expect((await read(gpxOf(waypoint(0, 0)))).recording).toBeUndefined();
    expect((await read(gpxOf(track("T", segment([0, 0]))))).recording).toBeUndefined();
  });

  it("is on the side of 180 degrees where the position is", async () => {
    const xml = gpxOf(track("T", segment([179, 0], [-179, 0])));
    expect([...(await profile(xml)).longitude]).toEqual([179, -179]);
  });
});

/** Hills, with one high and one low position of each value on its own. */
const ele = (i: number): number =>
  i === 1234 ? 900 : i === 3456 ? -50 : 400 + 50 * Math.sin(i / 200);
const hr = (i: number): number => (i === 777 ? 199 : i === 4321 ? 35 : 120);
const point = (i: number) => [i / 10_000, 0, at(i, ele(i)) + sensors(hr(i), 80)] as const;

describe("a profile with fewer positions", () => {
  const count = 5000;
  const all = Array.from({ length: count }, (_, i) => point(i));
  const xml = gpxOf(track("T", segment(...all.slice(0, 2000)), segment(...all.slice(2000))));

  it("has at most so many, with the ends, and the highest and the lowest of each value", async () => {
    for (const most of [20, 100, 501]) {
      const {
        positions,
        longitude,
        elevation = [],
        heartRate = [],
        starts,
      } = await profile(xml, most);
      expect(positions).toBe(count);
      expect(longitude.length).toBeLessThanOrEqual(most);
      expect(longitude.length).toBeGreaterThan(most / 2);
      expect([longitude[0], longitude.at(-1)]).toEqual([0, 0.4999]);
      expect([Math.min(...elevation), Math.max(...elevation)]).toEqual([-50, 900]);
      expect([Math.min(...heartRate), Math.max(...heartRate)]).toEqual([35, 199]);
      expect([...longitude]).toEqual([...longitude].toSorted((a, b) => a - b));
      expect(starts).toHaveLength(2);
      expect(longitude[(starts[1] ?? 0) - 1]).toBeLessThan(0.2);
      expect(longitude[starts[1] ?? 0]).toBeGreaterThanOrEqual(0.2);
    }
  });

  it("follows the hills", async () => {
    const { longitude, elevation = new Float32Array() } = await profile(xml, 200);
    // A straight line between those that are left is never far from what was there.
    let next = 1;
    for (let i = 0; i < count; i += 1) {
      while ((longitude[next] ?? 0) < i / 10_000) {
        next += 1;
      }
      const [a, b] = [longitude[next - 1] ?? 0, longitude[next] ?? 0];
      const share = (i / 10_000 - a) / (b - a);
      const line = (elevation[next - 1] ?? 0) * (1 - share) + (elevation[next] ?? 0) * share;
      const isPeak = Math.abs(i - 1234) < 60 || Math.abs(i - 3456) < 60;
      expect(isPeak || Math.abs(line - ele(i)) < 12).toBe(true);
    }
  });

  it("is whole when it has no more than that", async () => {
    const whole = await profile(xml);
    expect(await profile(xml, count)).toEqual(whole);
    expect(await profile(xml, 1_000_000)).toEqual(whole);
  });

  it("has two at the least", async () => {
    expect([...(await profile(xml, 2)).longitude]).toEqual([0, 0.4999]);
    for (const most of [1, 0, -5, 2.5, Number.NaN]) {
      await expect(profile(xml, most)).rejects.toThrow(RangeError);
    }
  });
});
