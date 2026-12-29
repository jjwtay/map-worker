import { describe, expect, it } from "vitest";

import { Inbox } from "../src/internal/inbox.ts";
import { alertXml, feedXml, type TestAlert } from "./alert-xml.ts";

const { signal } = new AbortController();
const FEED = "https://a.example/feed";
const link = (name: string) => `https://a.example/${name}`;

/** A server whose files can change, and that says what it was asked for. */
function start(alerts: Readonly<Record<string, TestAlert | string>>) {
  const files = new Map<string, string>();
  const updated = new Map<string, string>();
  const asked: string[] = [];
  let atOnce = 0;
  let mostAtOnce = 0;
  const put = (name: string, alert: TestAlert | string, time = "2026-12-28T00:00:00Z") => {
    files.set(link(name), typeof alert === "string" ? alert : alertXml(alert));
    updated.set(link(name), time);
  };
  for (const [name, alert] of Object.entries(alerts)) put(name, alert);
  const bytes = async (url: string) => {
    asked.push(url.slice(FEED.length - 4));
    atOnce += 1;
    mostAtOnce = Math.max(mostAtOnce, atOnce);
    await new Promise((resolve) => setTimeout(resolve, 1));
    atOnce -= 1;
    const text = url === FEED ? feedXml(Object.fromEntries(updated)) : files.get(url);
    if (text === undefined) throw new Error("not there");
    return new TextEncoder().encode(text);
  };
  const inbox = new Inbox(FEED, { bytes });
  const load = async (onSome: () => void = () => {}) => {
    asked.length = 0;
    await inbox.load(signal, onSome);
  };
  const names = () => inbox.alerts.map(({ identifier }) => identifier).toSorted();
  return { inbox, files, updated, asked, put, load, names, most: () => mostAtOnce };
}

const noFeed = async () => new TextEncoder().encode("<html></html>");

describe("Inbox", () => {
  it("loads the feed, and then each alert once", async () => {
    const { load, names, asked, inbox } = start({ a: { identifier: "a" }, b: { identifier: "b" } });
    await load();
    expect(names()).toEqual(["a", "b"]);
    expect(asked).toEqual(["feed", "a", "b"]);
    expect(inbox.missing).toBe(0);
    await load();
    expect(asked).toEqual(["feed"]);
    expect(names()).toEqual(["a", "b"]);
  });

  it("loads links that are relative to the feed", async () => {
    const asked: string[] = [];
    const files: Readonly<Record<string, string>> = {
      "https://a.example/caps/feed.atom": feedXml({ "one.xml": "", "/two.xml": "" }),
      "https://a.example/caps/one.xml": alertXml({ identifier: "one" }),
      "https://a.example/two.xml": alertXml({ identifier: "two" }),
    };
    const bytes = async (url: string) => {
      asked.push(url);
      return new TextEncoder().encode(files[url]);
    };
    const inbox = new Inbox("https://a.example/caps/feed.atom", { bytes });
    await inbox.load(signal, () => {});
    expect(asked).toEqual(Object.keys(files));
    expect(inbox.alerts.map(({ identifier }) => identifier)).toEqual(["one", "two"]);
  });

  it("loads what is new or changed, and forgets what the feed does not have any more", async () => {
    const { load, names, asked, put, updated } = start({
      a: { identifier: "a" },
      b: { identifier: "b" },
    });
    await load();
    put("b", { identifier: "b2" }, "2026-12-28T01:00:00Z");
    put("c", { identifier: "c" });
    updated.delete(link("a"));
    await load();
    expect(asked).toEqual(["feed", "b", "c"]);
    expect(names()).toEqual(["b2", "c"]);
  });

  it("asks for no more than 6 at once, and says how many are missing at first", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 40 }, (_, index) => [`n${index}`, { identifier: `${index}` }]),
    );
    const { load, inbox, most, names } = start(many);
    const missing: number[] = [];
    await load(() => missing.push(inbox.missing));
    expect(most()).toBe(6);
    expect(missing[0]).toBe(40);
    expect(missing.at(-1)).toBe(0);
    expect(names()).toHaveLength(40);
  });

  it("goes on without an alert that cannot be read, and does not load it again", async () => {
    const { load, names, asked, inbox } = start({ a: { identifier: "a" }, b: "<html></html>" });
    await load();
    expect(names()).toEqual(["a"]);
    expect(inbox.problems).toBe(1);
    await load();
    expect(asked).toEqual(["feed"]);
    expect(inbox.problems).toBe(1);
  });

  it("tries one again that could not be loaded", async () => {
    const { load, names, asked, inbox, files, put } = start({
      a: { identifier: "a" },
      b: { identifier: "b" },
    });
    files.delete(link("b"));
    await load();
    expect(names()).toEqual(["a"]);
    expect(inbox.problems).toBe(1);
    put("b", { identifier: "b" });
    await load();
    expect(asked).toEqual(["feed", "b"]);
    expect(names()).toEqual(["a", "b"]);
    expect(inbox.problems).toBe(0);
  });

  it("stops asking a server that refuses, and begins with the others the next time", async () => {
    const many = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [`n${index}`, { identifier: `${index}` }]),
    );
    const { load, inbox, asked, files, names } = start({ a: { identifier: "a" }, ...many });
    const all = new Map(files);
    for (const url of all.keys()) if (url !== link("a")) files.delete(url);
    await load();
    expect(asked.length).toBeLessThan(20);
    expect(inbox.problems).toBe(100);
    expect(inbox.missing).toBe(0);
    const refused = new Set(asked.slice(2));
    for (const [url, text] of all) files.set(url, text);
    await load();
    expect(asked.slice(1, 7).some((name) => refused.has(name))).toBe(false);
    expect(names()).toHaveLength(101);
    expect(inbox.problems).toBe(0);
  });

  it("fails when none of the alerts can be loaded, and keeps those from before", async () => {
    const { load, names, files, put } = start({ a: { identifier: "a" } });
    await load();
    put("b", { identifier: "b" });
    files.delete(link("b"));
    await expect(load()).rejects.toThrow("not there");
    expect(names()).toEqual(["a"]);
  });

  it("fails for something that is no feed", async () => {
    const inbox = new Inbox(FEED, { bytes: noFeed });
    await expect(inbox.load(signal, () => {})).rejects.toThrow();
  });

  it("takes alerts that are in the feed itself", async () => {
    const inside = alertXml({ identifier: "x" }).replace(/^<\?.*\?>/, "");
    const feed = `<rss version="2.0"><channel><title>All</title>
      <item><title>One</title><link>https://a.example/page</link>${inside}</item></channel></rss>`;
    const asked: string[] = [];
    const bytes = async (url: string) => {
      asked.push(url);
      return new TextEncoder().encode(feed);
    };
    const inbox = new Inbox(FEED, { bytes });
    await inbox.load(signal, () => {});
    expect(inbox.alerts.map(({ identifier }) => identifier)).toEqual(["x"]);
    expect(asked).toEqual([FEED]);
  });
});
