/** Loads a feed, and the alerts that it names. */
import { type FeedEntry, parseFeed } from "@cap-alerts-ts/feed";
import { parseAlert } from "@cap-alerts-ts/parser";
import { yieldToMessages } from "@map-worker/core/plugin";
import { saxAdapter } from "@xmlez/adapter-sax";

import type { Download } from "./web.js";

type Alert = ReturnType<typeof parseAlert>;

/** How many alerts are loaded at once. More is faster, but a server can block who asks for too many. */
const AT_ONCE = 6;
/** After so many failures without a success in between, the server is not asked for the others. */
const ENOUGH = 6;
/** How long to wait before showing what has come in the meantime. */
const PAUSE = 2000;
/** The longest that one download can take. */
const LIMIT = 30_000;

interface Known {
  /** What the feed said of the link when it was loaded. */
  readonly updated: string | undefined;
  /** Not there when it cannot be read, so that it is not loaded again and again. */
  readonly alert: Alert | undefined;
}

function read(xml: string): Alert | undefined {
  try {
    return parseAlert(xml, saxAdapter);
  } catch {
    return undefined;
  }
}

/** Each link once, with its last change. */
function linksOf(entries: readonly FeedEntry[]): ReadonlyMap<string, string | undefined> {
  const links = new Map<string, string | undefined>();
  for (const { alert, link, updated } of entries) {
    if (alert === undefined && link !== undefined) {
      const before = links.get(link);
      const isLater = before === undefined || Date.parse(updated ?? "") > Date.parse(before);
      links.set(link, isLater ? updated : before);
    }
  }
  return links;
}

/** The alerts of a feed. It keeps those that it has, and only loads the others. */
export class Inbox {
  readonly #feed: string;
  readonly #download: Download;
  #inside: readonly Alert[] = [];
  #known = new Map<string, Known>();
  #missing = 0;
  #failed = 0;
  /** The links that failed the last time. They come last, so that they cannot hold up the others. */
  #refused: ReadonlySet<string> = new Set();

  constructor(feed: string, download: Download) {
    this.#feed = feed;
    this.#download = download;
  }

  /** All that could be read, also tests and those that are over. */
  get alerts(): readonly Alert[] {
    return [...this.#inside, ...[...this.#known.values()].flatMap(({ alert }) => alert ?? [])];
  }

  /** How many are still to be loaded. */
  get missing(): number {
    return this.#missing;
  }

  /** How many could not be loaded or read. */
  get problems(): number {
    const unreadable = [...this.#known.values()].filter(({ alert }) => alert === undefined);
    return this.#failed + unreadable.length;
  }

  /**
   * Loads what is new.
   *
   * @param onSome - Is called when the feed is read, when all is there, and at times in between.
   * @throws Error when the feed cannot be loaded or read, or when no new alert can be loaded.
   */
  async load(signal: AbortSignal, onSome: () => void): Promise<void> {
    const xml = await this.#textOf(this.#feed, signal);
    // Reading it is one step, so let images that wait go first.
    await yieldToMessages();
    signal.throwIfAborted();
    const { entries } = parseFeed(xml, saxAdapter);
    const links = linksOf(entries);
    const waiting = [...links]
      .filter(([link, updated]) => {
        const known = this.#known.get(link);
        return known === undefined || known.updated !== updated;
      })
      .toSorted(([a], [b]) => Number(this.#refused.has(a)) - Number(this.#refused.has(b)));
    this.#inside = entries.flatMap(({ alert }) => alert ?? []);
    this.#known = new Map([...this.#known].filter(([link]) => links.has(link)));
    this.#missing = waiting.length;
    this.#failed = 0;
    onSome();
    if (waiting.length > 0) {
      await this.#loadAll(waiting, signal, onSome);
      onSome();
    }
  }

  async #loadAll(
    waiting: readonly (readonly [link: string, updated: string | undefined])[],
    signal: AbortSignal,
    onSome: () => void,
  ): Promise<void> {
    const rest = waiting.values();
    let shownAt = Date.now();
    let problem: unknown;
    let inARow = 0;
    const refused = new Set<string>();
    this.#refused = refused;
    const loadSome = async (): Promise<void> => {
      // All of these take from the same list.
      for (const [link, updated] of rest) {
        if (inARow >= ENOUGH) {
          this.#failed += 1;
          this.#missing -= 1;
          continue;
        }
        try {
          const alert = read(await this.#textOf(link, signal));
          signal.throwIfAborted();
          this.#known.set(link, { updated, alert });
          inARow = 0;
        } catch (error) {
          signal.throwIfAborted();
          problem = error;
          this.#failed += 1;
          inARow += 1;
          refused.add(link);
        }
        this.#missing -= 1;
        if (this.#missing > 0 && Date.now() - shownAt >= PAUSE) {
          shownAt = Date.now();
          onSome();
        }
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, loadSome));
    if (this.#failed === waiting.length) {
      throw problem;
    }
  }

  async #textOf(url: string, signal: AbortSignal): Promise<string> {
    const limit = AbortSignal.any([signal, AbortSignal.timeout(LIMIT)]);
    return new TextDecoder().decode(await this.#download(url, limit));
  }
}
