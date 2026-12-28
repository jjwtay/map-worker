/** Where a KML document is from, and so where its links to other files go. */
import type { Archive } from "./archives.js";

/** How many links there can be from the file to one that is loaded with it. */
const MOST_LEVELS = 5;

/** The same for links with a region. Files that are split have one for each few levels of zoom. */
const MOST_REGION_LEVELS = 30;

/** Why a link is not followed, which stays the same. */
export class NotFollowed extends Error {}

export class Origin {
  /** The address of the document, or nothing for a file that the user has opened. */
  readonly base: string | undefined;
  /** Not there for the file itself. */
  readonly level: number;
  /** The addresses of the document, and of those that led to it. */
  readonly #above: ReadonlySet<string>;
  /** The archive that it is in. */
  readonly archive: Archive | undefined;

  constructor(base: string | undefined, { level = 0, above = [], archive }: OriginDetails = {}) {
    this.base = base;
    this.level = level;
    this.#above = new Set([...above, ...(base === undefined ? [] : [withoutHash(base)])]);
    this.archive = archive;
  }

  /** The document when it turned out to be in an archive, where it has the address `base`. */
  inside(archive: Archive, base: string): Origin {
    return new Origin(base, { level: this.level, above: this.#above, archive });
  }

  /** What `href` links to from here. */
  next(address: string, archive?: Archive): Origin {
    return new Origin(address, {
      level: this.level + 1,
      above: this.#above,
      ...(archive !== undefined && { archive }),
    });
  }

  /** A complete address for a link, or the link as it is when there is none. */
  resolve(href: string): string {
    return URL.parse(href, this.base)?.href ?? href;
  }

  /** The address of a linked KML file. Throws, with a message for people, when it is not followed. */
  follow(href: string, hasRegion = false): string {
    const most = hasRegion ? MOST_REGION_LEVELS : MOST_LEVELS;
    const address = withoutHash(this.resolve(href));
    if (!URL.canParse(address)) {
      throw new NotFollowed(
        `The link leads to another file next to the KML, "${href}", which a page cannot open. A KMZ can have both.`,
      );
    }
    if (!/^https?:/.test(address)) {
      throw new NotFollowed(`"${href}" is not an address of the web, so it cannot be loaded`);
    }
    if (this.#above.has(address)) {
      throw new NotFollowed("The link leads back to a file that it is in");
    }
    if (this.level >= most) {
      throw new NotFollowed(`The link is more than ${most} levels away from the file`);
    }
    return address;
  }
}

interface OriginDetails {
  readonly level?: number;
  readonly above?: Iterable<string>;
  readonly archive?: Archive;
}

function withoutHash(address: string): string {
  return address.replace(/#.*$/s, "");
}
