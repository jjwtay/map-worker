/** The network links of a file: how far each is, and which are loaded next, or again. */
import type { KmlNode } from "../types.js";
import { type Activity, regionFor } from "./activity.js";
import { Archives } from "./archives.js";
import type { Origin } from "./origin.js";
import { NotFollowed } from "./origin.js";
import { isIn, type View } from "./region.js";
import { type Control, delayOf, type Refresh } from "./refresh-times.js";
import { isOn, type TreeNode } from "./tree.js";

export type LinkState = NonNullable<KmlNode["link"]>;

/** A link as it is in its document. */
export interface NewLink {
  readonly href: string;
  /** The document that has the link. */
  readonly origin: Origin;
  readonly refresh: Refresh | undefined;
}

export interface Link {
  readonly node: TreeNode;
  from: NewLink;
  state: LinkState;
  control: Control;
  /** Whether it is to be loaded once more, as soon as it is shown. */
  isDue: boolean;
  /** Whether it is loading, or waits for others that are. */
  isBusy: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
  /** For one with a region: when an image last had it, in milliseconds since 1970. */
  used: number;
  /** The same for an image that somebody has asked for, and not one that is drawn ahead. */
  seen: number;
  readonly stopping: AbortController;
}

/** How many are loaded at the same time. */
const AT_ONCE = 4;
/** Whether a link is to be loaded before another one: those on the map are, and then the newest. */
const isBefore = (a: Link, b: Link): boolean =>
  a.seen === b.seen ? a.used > b.used : a.seen > b.seen;
/** How many there can be for one file, so that a strange one cannot load without end. */
const MOST_FILES = 100;

/** How many with a region are kept at the same time. The largest screens need about 700. */
const MOST_WITH_REGION = 1000;
/** How long one of them is kept at least after the last image that had it, in milliseconds. */
const KEPT_FOR = 10_000;

/** What the links need of the file that has them. */
export interface LinkHooks {
  /** Loads what a link leads to, and rejects when that is not possible. */
  readonly load: (link: Link, signal: AbortSignal) => Promise<Control>;
  /**
   * Is called when the state of any link is another one.
   *
   * @param ended - The one that was loaded, when there can be other things to draw.
   * @param isRefresh - Whether it had something before.
   */
  readonly changed: (ended?: Link, isRefresh?: boolean) => void;
  /** Asks for new images of the regions of links, since only an image says whether they are needed. */
  readonly look: (links: readonly Link[]) => void;
  /** Takes away what was loaded for links. */
  readonly drop: (links: readonly Link[]) => Promise<void>;
}

const addressOf = ({ href, origin }: NewLink): string => origin.resolve(href);

/** Whether two links lead to the same file. */
export function isSame(a: NewLink, b: NewLink): boolean {
  return addressOf(a) === addressOf(b);
}

export class Links {
  readonly #links = new Map<TreeNode, Link>();
  readonly #queue: Link[] = [];
  /** Those that were begun, also when they failed. */
  readonly #begun = new Set<Link>();
  #running = 0;
  /** Those with a region that have a place, the first that got one first. */
  readonly #kept = new Set<Link>();
  /** Those that an image needs, but for which there is no place. */
  readonly #left = new Set<Link>();
  #leftTimer: ReturnType<typeof setTimeout> | undefined;
  readonly #hooks: LinkHooks;

  constructor(hooks: LinkHooks) {
    this.#hooks = hooks;
  }

  /** All of them, whatever their state. */
  all(): Iterable<Link> {
    return this.#links.values();
  }

  add(node: TreeNode, from: NewLink): void {
    this.#links.set(node, {
      node,
      from,
      state: { type: "waiting" },
      control: {},
      isDue: true,
      isBusy: false,
      timer: undefined,
      used: 0,
      seen: 0,
      stopping: new AbortController(),
    });
  }

  get(node: TreeNode): Link | undefined {
    return this.#links.get(node);
  }

  /** The document of a link was loaded again, and has the link still. What it has loaded stays. */
  renew(link: Link, from: NewLink): void {
    link.from = from;
    // The other files of an archive are new when the archive is. One that failed may work now.
    link.isDue ||= Archives.has(addressOf(from)) || link.state.type === "failed";
    if (link.timer === undefined && !link.isBusy && link.state.type === "loaded") {
      this.#wait(link, false);
    }
  }

  /** Forgets a link that is gone, and stops it. */
  remove(node: TreeNode): void {
    const link = this.#links.get(node);
    if (link !== undefined) {
      link.stopping.abort();
      clearTimeout(link.timer);
      this.#links.delete(node);
      this.#begun.delete(link);
      this.#kept.delete(link);
      this.#left.delete(link);
    }
  }

  stop(): void {
    clearTimeout(this.#leftTimer);
    for (const node of this.#links.keys()) {
      this.remove(node);
    }
  }

  /** Begins with all that are shown and are to be loaded, but for those with a region. */
  startShown(): void {
    this.#start(
      [...this.#links.values()].filter(({ isDue, node }) => isDue && regionFor(node) === undefined),
    );
  }

  /** Begins with those whose regions are active in an image. */
  startIn({ bbox }: View, activity: Activity, isAhead = false): void {
    const now = Date.now();
    const wanted: Link[] = [];
    for (const link of this.#links.values()) {
      const { node } = link;
      const region = regionFor(node);
      if (region && isOn(node) && isIn(region, bbox) && activity.isActive(node)) {
        // Those that it came from are needed as long as it is.
        for (let at: TreeNode | undefined = node; at !== undefined; at = at.parent) {
          const above = this.#links.get(at);
          if (above !== undefined) {
            above.used = now;
            above.seen = isAhead ? above.seen : now;
          }
        }
        if (link.isDue) {
          wanted.push(link);
        }
      }
    }
    if (wanted.length > 0) {
      this.#start(wanted);
    }
  }

  /** Tries those that failed again, all or only some. Says whether there were any. */
  retry(nodes?: readonly TreeNode[]): boolean {
    const wanted = nodes && new Set(nodes);
    const failed = [...this.#links.values()].filter(
      ({ node, state, isBusy }) =>
        (state.type === "failed" || (state.type === "loaded" && state.outdated !== undefined)) &&
        (wanted === undefined || wanted.has(node)) &&
        !isBusy &&
        isOn(node),
    );
    const withRegion = failed.filter(({ node }) => regionFor(node) !== undefined);
    if (withRegion.length > 0) {
      for (const link of withRegion) {
        link.isDue = true;
      }
      this.#hooks.look(withRegion);
    }
    this.#start(failed.filter((link) => !withRegion.includes(link)));
    return failed.length > 0;
  }

  #start(links: readonly Link[]): void {
    let isOther = false;
    const dropped: Link[] = [];
    for (const link of links.filter(({ node, isBusy }) => !isBusy && isOn(node))) {
      if (regionFor(link.node) !== undefined) {
        if (!this.#kept.has(link) && !this.#makeRoom(dropped)) {
          // It is still to be loaded, so a later image can have it.
          this.#lookLater(link);
          continue;
        }
        this.#kept.add(link);
        this.#left.delete(link);
      } else if (this.#begun.size >= MOST_FILES && !this.#begun.has(link)) {
        const message = `There are ${MOST_FILES} linked files already, which is the most`;
        link.state = { type: "failed", message };
        link.isDue = false;
        isOther = true;
        continue;
      } else {
        this.#begun.add(link);
      }
      link.isDue = false;
      clearTimeout(link.timer);
      link.timer = undefined;
      link.isBusy = true;
      // One that is loaded keeps what it has until there is something new.
      if (link.state.type !== "loaded") {
        link.state = { type: "loading" };
        isOther = true;
      }
      this.#queue.push(link);
    }
    if (dropped.length > 0) {
      void this.#drop(dropped);
    }
    if (isOther) {
      this.#hooks.changed();
    }
    this.#next();
  }

  /** Makes a place for one with a region, when there is none. Says whether there is one now. */
  #makeRoom(dropped: Link[]): boolean {
    if (this.#kept.size < MOST_WITH_REGION) {
      return true;
    }
    const before = Date.now() - KEPT_FOR;
    let oldest: Link | undefined;
    for (const link of this.#kept) {
      // Of those that are as old, the last goes first, since it can be in one of the others.
      if (!link.isBusy && link.used <= Math.min(before, oldest?.used ?? before)) {
        oldest = link;
      }
    }
    if (oldest === undefined) {
      return false;
    }
    this.#kept.delete(oldest);
    oldest.isBusy = true;
    dropped.push(oldest);
    return true;
  }

  async #drop(links: readonly Link[]): Promise<void> {
    const now = Date.now();
    for (const link of links) {
      clearTimeout(link.timer);
      link.timer = undefined;
    }
    await this.#hooks.drop(links);
    for (const link of links) {
      link.state = { type: "waiting" };
      link.control = {};
      link.isDue = true;
      link.isBusy = false;
    }
    this.#hooks.changed();
    // An image could not have these in the meantime.
    const missed = links.filter(({ used, stopping }) => used >= now && !stopping.signal.aborted);
    if (missed.length > 0) {
      this.#hooks.look(missed);
    }
  }

  /** Looks once more after some time, when others may have made place. */
  #lookLater(link: Link): void {
    this.#left.add(link);
    this.#leftTimer ??= setTimeout(() => {
      this.#leftTimer = undefined;
      const left = [...this.#left];
      this.#left.clear();
      if (left.length > 0) {
        this.#hooks.look(left);
      }
    }, KEPT_FOR);
  }

  #next(): void {
    while (this.#running < AT_ONCE) {
      const link = this.#takeNext();
      if (link === undefined) {
        return;
      }
      if (!link.stopping.signal.aborted) {
        this.#running += 1;
        void this.#run(link);
      }
    }
  }

  /** The map can have moved on, so of those with a region the one that it needed last is first. */
  #takeNext(): Link | undefined {
    const next =
      this.#queue.find(({ node }) => regionFor(node) === undefined) ??
      this.#queue.reduce<Link | undefined>(
        (best, link) => (best === undefined || isBefore(link, best) ? link : best),
        undefined,
      );
    if (next !== undefined) {
      this.#queue.splice(this.#queue.indexOf(next), 1);
    }
    return next;
  }

  async #run(link: Link): Promise<void> {
    const { signal } = link.stopping;
    const before = link.state;
    let hasFailed = false;
    try {
      link.control = await this.#hooks.load(link, signal);
      link.state = { type: "loaded" };
    } catch (error) {
      hasFailed = true;
      const message = error instanceof Error ? error.message : String(error);
      link.state =
        before.type === "loaded"
          ? { type: "loaded", outdated: message }
          : { type: "failed", message };
      if (error instanceof NotFollowed) {
        // It would be the same each time.
        link.from = { ...link.from, refresh: undefined };
      }
    }
    this.#running -= 1;
    link.isBusy = false;
    if (!signal.aborted) {
      this.#wait(link, hasFailed);
      // After a refresh that failed, the map is as it was.
      const isRefresh = before.type === "loaded";
      this.#hooks.changed(hasFailed && isRefresh ? undefined : link, isRefresh);
      this.startShown();
    }
    this.#next();
  }

  /** Loads a link again after some time, when it is one that refreshes. */
  #wait(link: Link, hasFailed: boolean): void {
    const { refresh } = link.from;
    // The files of an archive are always the same.
    const isFromWeb = !Archives.has(addressOf(link.from));
    const delay =
      refresh && isFromWeb ? delayOf(refresh, link.control, Date.now(), hasFailed) : undefined;
    clearTimeout(link.timer);
    link.timer =
      delay === undefined
        ? undefined
        : setTimeout(() => {
            link.timer = undefined;
            link.isDue = true;
            if (regionFor(link.node) === undefined) {
              this.startShown();
            } else {
              this.#hooks.look([link]);
            }
          }, delay);
  }
}
