/** The network links of a file: how far each is, and which are loaded next. */
import type { KmlNode } from "../types.js";
import type { Origin } from "./origin.js";
import type { TreeNode } from "./tree.js";

export type LinkState = NonNullable<KmlNode["link"]>;

export interface Link {
  readonly node: TreeNode;
  readonly href: string;
  /** The document that has the link. */
  readonly origin: Origin;
  state: LinkState;
}

/** How many are loaded at the same time. */
const AT_ONCE = 4;
/** How many there can be for one file, so that a strange one cannot load without end. */
const MOST_FILES = 100;

export class Links {
  readonly #links = new Map<number, Link>();
  readonly #queue: Link[] = [];
  /** Those that were begun, also when they failed. */
  readonly #begun = new Set<Link>();
  #running = 0;
  readonly #load: (link: Link) => Promise<void>;
  readonly #changed: (hasEnded: boolean) => void;

  /**
   * @param load - Loads what a link leads to, and rejects when that is not possible.
   * @param changed - Is called when the state of any link is another one, and whether one has ended,
   * so that there can be more to draw.
   */
  constructor(load: (link: Link) => Promise<void>, changed: (hasEnded: boolean) => void) {
    this.#load = load;
    this.#changed = changed;
  }

  add(node: TreeNode, href: string, origin: Origin): void {
    this.#links.set(node.id, { node, href, origin, state: { type: "waiting" } });
  }

  stateOf(node: number): LinkState | undefined {
    return this.#links.get(node)?.state;
  }

  /** Begins with all that are shown and were not begun yet. */
  startShown(): void {
    this.#start([...this.#links.values()].filter(({ state }) => state.type === "waiting"));
  }

  /** Tries those that failed again, all or only some. Says whether there were any. */
  retry(nodes?: readonly TreeNode[]): boolean {
    const wanted = nodes && new Set(nodes);
    return this.#start(
      [...this.#links.values()].filter(
        ({ node, state }) =>
          state.type === "failed" &&
          (wanted === undefined || wanted.has(node)) &&
          // What was read before it failed is there still, and would be there twice.
          node.children?.length === 0,
      ),
    );
  }

  #start(links: readonly Link[]): boolean {
    const shown = links.filter(({ node }) => node.link?.isShown === true);
    for (const link of shown) {
      if (this.#begun.size >= MOST_FILES && !this.#begun.has(link)) {
        const message = `There are ${MOST_FILES} linked files already, which is the most`;
        link.state = { type: "failed", message };
        continue;
      }
      this.#begun.add(link);
      link.state = { type: "loading" };
      this.#queue.push(link);
    }
    if (shown.length > 0) {
      this.#changed(false);
      this.#next();
    }
    return shown.length > 0;
  }

  #next(): void {
    while (this.#running < AT_ONCE) {
      const link = this.#queue.shift();
      if (link === undefined) {
        return;
      }
      this.#running += 1;
      void this.#run(link);
    }
  }

  async #run(link: Link): Promise<void> {
    try {
      await this.#load(link);
      link.state = { type: "loaded" };
    } catch (error) {
      link.state = {
        type: "failed",
        message: error instanceof Error ? error.message : String(error),
      };
    }
    this.#running -= 1;
    this.#changed(true);
    this.#next();
  }
}
