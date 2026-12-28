import { describe, expect, it } from "vitest";

import { weatherFile } from "../examples/map/weather-proxy.ts";

const ask = (link: string) => weatherFile(`/proxy?url=${encodeURIComponent(link)}`);

describe("the proxy of the demo", () => {
  it("loads the files of the Aviation Weather Center", () => {
    const link = "https://aviationweather.gov/data/cache/metars.cache.xml.gz";
    expect(ask(link)).toBe(link);
  });

  it.each([
    "http://aviationweather.gov/data/cache/metars.cache.xml.gz",
    "https://aviationweather.gov.example.com/data/cache/metars.cache.xml.gz",
    "https://someone@example.com/data/cache/metars.cache.xml.gz",
    "https://aviationweather.gov:8443/data/cache/metars.cache.xml.gz",
    "https://aviationweather.gov/data/cache/../../api/data/metar",
    "https://aviationweather.gov/api/data/metar",
    "http://localhost/data/cache/metars.cache.xml.gz",
    "no address",
  ])("refuses %s", (link) => {
    expect(ask(link)).toBeUndefined();
  });

  it("refuses a request without an address", () => {
    expect(weatherFile("/proxy")).toBeUndefined();
  });
});
