/** The network links of a file: how far each is, and which are loaded next, or again. */
import type { KmlNode } from "../types.js";
import { Archives } from "./archives.js";
import type { Origin } from "./origin.js";
import { NotFollowed } from "./origin.js";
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
  readonly stopping: AbortController;
}

/** How many are loaded at the same time. */
const AT_ONCE = 4;
/** How many there can be for one file, so that a strange one cannot load without end. */
const MOST_FILES = 100;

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
  readonly #load: (link: Link, signal: AbortSignal) => Promise<Control>;
  readonly #changed: (hasEnded: boolean) => void;

  /**
   * @param load - Loads what a link leads to, and rejects when that is not possible.
   * @param changed - Is called when the state of any link is another one, and whether one has ended,
   * so that there can be other things to draw.
   */
  constructor(
    load: (link: Link, signal: AbortSignal) => Promise<Control>,
    changed: (hasEnded: boolean) => void,
  ) {
    this.#load = load;
    this.#changed = changed;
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
    }
  }

  stop(): void {
    for (const node of this.#links.keys()) {
      this.remove(node);
    }
  }

  /** Begins with all that are shown and are to be loaded. */
  startShown(): void {
    this.#start([...this.#links.values()].filter(({ isDue }) => isDue));
  }

  /** Tries those that failed again, all or only some. Says whether there were any. */
  retry(nodes?: readonly TreeNode[]): boolean {
    const wanted = nodes && new Set(nodes);
    return this.#start(
      [...this.#links.values()].filter(
        ({ node, state }) =>
          (state.type === "failed" || (state.type === "loaded" && state.outdated !== undefined)) &&
          (wanted === undefined || wanted.has(node)),
      ),
    );
  }

  #start(links: readonly Link[]): boolean {
    const shown = links.filter(({ node, isBusy }) => !isBusy && isOn(node));
    let isOther = false;
    for (const link of shown) {
      link.isDue = false;
      clearTimeout(link.timer);
      link.timer = undefined;
      if (this.#begun.size >= MOST_FILES && !this.#begun.has(link)) {
        const message = `There are ${MOST_FILES} linked files already, which is the most`;
        link.state = { type: "failed", message };
        isOther = true;
        continue;
      }
      this.#begun.add(link);
      link.isBusy = true;
      // One that is loaded keeps what it has until there is something new.
      if (link.state.type !== "loaded") {
        link.state = { type: "loading" };
        isOther = true;
      }
      this.#queue.push(link);
    }
    if (isOther) {
      this.#changed(false);
    }
    this.#next();
    return shown.length > 0;
  }

  #next(): void {
    while (this.#running < AT_ONCE) {
      const link = this.#queue.shift();
      if (link === undefined) {
        return;
      }
      if (!link.stopping.signal.aborted) {
        this.#running += 1;
        void this.#run(link);
      }
    }
  }

  async #run(link: Link): Promise<void> {
    const { signal } = link.stopping;
    const before = link.state;
    let hasFailed = false;
    try {
      link.control = await this.#load(link, signal);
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
      this.#changed(!hasFailed || before.type !== "loaded");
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
            this.startShown();
          }, delay);
  }
}
