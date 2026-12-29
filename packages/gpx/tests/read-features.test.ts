import { trackStats } from "@gpx-ts/stats";
import { describe, expect, it, vi } from "vitest";

import { type GpxFeature, readFeatures } from "../src/internal/read-features.ts";
import { at, colored, gpxOf, route, segment, track, waypoint } from "./gpx-xml.ts";

interface Options {
  readonly onProblem?: () => void;
  readonly pieceLength?: number;
}

async function read(xml: string, options: Options = {}): Promise<readonly GpxFeature[]> {
  const found: GpxFeature[] = [];
  const all = { file: "monday", minElevationChange: 3, onProblem: () => {}, ...options };
  for await (const features of readFeatures([xml], all)) {
    found.push(...features);
  }
  return found;
}
/** Only the properties that there are. */
const propertiesOf = (feature: GpxFeature | undefined): object =>
  Object.fromEntries(
    Object.entries(feature?.feature.properties ?? {}).filter(([, value]) => value !== null),
  );

const long = (from: number): string =>
  segment(...Array.from({ length: 50 }, (_, i) => [from + i, i % 7, at(i, i)] as const));

describe("the features of a file", () => {
  it("are its waypoints, routes and tracks", async () => {
    const features = await read(
      gpxOf(`${waypoint(1, 2)}${waypoint(3, 4)}${route("R", [0, 0], [1, 1])}
        ${track("T", segment([5, 5], [6, 6]), segment([7, 7], [8, 9]))}`),
    );
    expect(features.map(({ feature }) => [feature.id, feature.geometry])).toEqual([
      ["monday/waypoint/1", { type: "Point", coordinates: [1, 2] }],
      ["monday/waypoint/2", { type: "Point", coordinates: [3, 4] }],
      [
        "monday/route/1",
        {
          type: "LineString",
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      ],
      [
        "monday/track/1",
        {
          type: "MultiLineString",
          coordinates: [
            [
              [5, 5],
              [6, 6],
            ],
            [
              [7, 7],
              [8, 9],
            ],
          ],
        },
      ],
    ]);
    expect(features.map(({ shape }) => shape?.kind)).toEqual(["point", "point", "line", "line"]);
    expect(features.at(-1)?.shape).toMatchObject({ box: [5, 5, 8, 9] });
  });

  it("have what the file says of them", async () => {
    const more = `<ele>400</ele><time>2026-05-01T12:00:00+02:00</time><name>Hut</name><cmt>c</cmt>
      <desc>d</desc><src>s</src><link href="https://a.example/"><text>A</text></link>
      <sym>Lodge</sym><type>inn</type>`;
    const [hut] = await read(gpxOf(waypoint(1, 2, more)));
    expect(propertiesOf(hut)).toEqual({
      file: "monday",
      kind: "waypoint",
      name: "Hut",
      cmt: "c",
      desc: "d",
      src: "s",
      type: "inn",
      sym: "Lodge",
      links: '[{"href":"https://a.example/","text":"A"}]',
      time: "2026-05-01T10:00:00.000Z",
      elevation: 400,
    });
  });

  it("have the numbers of a track, without the ups and downs of GPS", async () => {
    const points = [100, 101, 99, 110, 108, 107, 104].map(
      (ele, i) => [i / 1000, 0, at(10 * i, ele)] as const,
    );
    const [ride] = await read(gpxOf(track("T", "<number>7</number>", segment(...points))));
    const { distance } = trackStats({
      trkseg: [{ trkpt: points.map(([lon, lat]) => ({ lon, lat })) }],
    });
    expect(propertiesOf(ride)).toEqual({
      file: "monday",
      kind: "track",
      name: "T",
      number: 7,
      start: "2026-05-01T00:00:00.000Z",
      end: "2026-05-01T00:01:00.000Z",
      duration: 60,
      movingDuration: 60,
      distance,
      gain: 10,
      loss: 6,
      lowest: 99,
      highest: 110,
    });
  });

  it("are the same in pieces of any length", async () => {
    const xml = gpxOf(`${waypoint(0, 0)}${route("R", [0, 0], [1, 1], [2, 2])}
      ${track("A", long(0), long(60))}${track("B", long(100))}`);
    const whole = await read(xml);
    expect(whole).toHaveLength(4);
    for (const pieceLength of [1, 700, 3000]) {
      expect(await read(xml, { pieceLength })).toEqual(whole);
    }
  });

  it("are those of GPX 1.0 too", async () => {
    const xml = gpxOf(
      `<wpt lat="2" lon="1"><url>https://a.example/</url></wpt>${track("T", segment([1, 1], [2, 2]))}`,
      "1.0",
    );
    const [place, ride] = await read(xml, { pieceLength: 1 });
    expect(propertiesOf(place)).toMatchObject({ links: '[{"href":"https://a.example/"}]' });
    expect(propertiesOf(ride)).toMatchObject({ kind: "track", name: "T" });
  });

  it("have the color of the file", async () => {
    const line = segment([0, 0], [1, 1]);
    const features = await read(
      gpxOf(track("A", colored("ff0000"), line) + track("B", colored("red"), line)),
    );
    expect(features.map(({ color }) => color)).toEqual(["#ff0000", undefined]);
  });

  it("do without what cannot be on a map", async () => {
    const onProblem = vi.fn();
    const xml =
      gpxOf(`<wpt lat="NaN" lon="1"/><wpt lat="1"/><wpt lat="1" lon="1"><time>soon</time></wpt>
      ${track("A", "<number>1.5</number>", segment([0, 0]), segment([1, 1], [Number.NaN, 2], [3, 3]))}
      ${track("B", segment([4, 4]))}${track("C")}`);
    const features = await read(xml, { onProblem });
    expect(features.map(({ feature }) => feature.geometry)).toEqual([
      null,
      { type: "Point", coordinates: [1, 1] },
      {
        type: "MultiLineString",
        coordinates: [
          [
            [1, 1],
            [3, 3],
          ],
        ],
      },
      null,
      null,
    ]);
    expect(features[1]?.feature.properties).toMatchObject({ time: null });
    expect(features[2]?.feature.properties).toMatchObject({ number: null });
    // Only the waypoint without a longitude is lost.
    expect(onProblem).toHaveBeenCalledTimes(1);
  });

  it("are on both sides of the map when they cross 180 degrees", async () => {
    const [flight] = await read(gpxOf(track("A", segment([179, 0], [-179, 0]))));
    expect(flight?.shape?.box).toEqual([-181, 0, 181, 0]);
    expect(flight?.feature.geometry).toMatchObject({
      coordinates: [
        [
          [179, 0],
          [-179, 0],
        ],
      ],
    });
  });

  it("are given as far as they were read when the file is cut off", async () => {
    const xml = gpxOf(track("A", segment([0, 0], [1, 1], [2, 2], [3, 3], [4, 4])));
    const found: GpxFeature[] = [];
    const options = { file: "a", minElevationChange: 3, onProblem: () => {}, pieceLength: 1 };
    const reading = async (): Promise<void> => {
      for await (const some of readFeatures([xml.slice(0, -40)], options)) {
        found.push(...some);
      }
    };
    await expect(reading()).rejects.toThrow(/cut off/);
    expect(found).toHaveLength(1);
    expect(found[0]?.feature.properties["name"]).toBe("A");
  });

  it("are none in something else", async () => {
    await expect(read("<kml/>")).rejects.toThrow("This is not a GPX file");
    await expect(read("hello")).rejects.toThrow("This is not a GPX file");
  });
});
