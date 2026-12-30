/** Which links with a region are kept: only so many, since a map can go over thousands. */
import type { Link } from "./link.js";

/** How many with a region are kept at the same time. The largest screens need about 700. */
const MOST = 1000;
/** How long one of them is kept at least after the last image that had it, in milliseconds. */
const KEPT_FOR = 10_000;

export class LinkPlaces {
  /** Those that have a place, the first that got one first. */
  readonly #kept = new Set<Link>();
  /** Those that an image needs, but for which there is no place. */
  readonly #left = new Set<Link>();
  #timer: ReturnType<typeof setTimeout> | undefined;
  readonly #look: (links: readonly Link[]) => void;

  /** @param look - Asks for new images of the links that had no place. */
  constructor(look: (links: readonly Link[]) => void) {
    this.#look = look;
  }

  /**
   * Gives a link a place, unless it has one. Says whether that was possible. Without a place, it is
   * looked at once more after some time, when others may have made one.
   *
   * @param dropped - Gets the link that has to go for it.
   */
  take(link: Link, dropped: Link[]): boolean {
    if (!this.#kept.has(link) && !this.#makeRoom(dropped)) {
      this.#lookLater(link);
      return false;
    }
    this.#kept.add(link);
    this.#left.delete(link);
    return true;
  }

  remove(link: Link): void {
    this.#kept.delete(link);
    this.#left.delete(link);
  }

  stop(): void {
    clearTimeout(this.#timer);
  }

  #makeRoom(dropped: Link[]): boolean {
    if (this.#kept.size < MOST) {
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

  #lookLater(link: Link): void {
    this.#left.add(link);
    this.#timer ??= setTimeout(() => {
      this.#timer = undefined;
      const left = [...this.#left];
      this.#left.clear();
      if (left.length > 0) {
        this.#look(left);
      }
    }, KEPT_FOR);
  }
}
