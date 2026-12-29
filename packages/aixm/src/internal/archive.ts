/**
 * Everything that was read. It joins what belongs to one feature over all pieces and files, such as an
 * airport and a NOTAM that closes it, since each alone would look right and be wrong.
 */
import type { AixmDocument } from "@aixm-ts/parser";

import { type Converted, type Item, type Joined, keyOf, type Member } from "./items.js";
import { Pace } from "./pace.js";
import { type Piece, reread, textOf } from "./pieces.js";

/** What the archive has to know of a file. */
export interface ArchiveFile {
  readonly id: string;
}

/** Where a member of a feature is. */
interface Place {
  readonly piece: Piece;
  /** Its number among the members of the piece. */
  readonly index: number;
}

interface Known {
  readonly places: Place[];
  converted: Converted;
}

interface FileParts {
  readonly pieces: Piece[];
  readonly keys: Set<string>;
  isShown: boolean;
}

/** How many pieces are kept as objects while features are joined. */
const MOST_READ = 8;
const NOTHING: Converted = { items: [], problems: 0, missing: [] };

/** Reads pieces again, and keeps the last ones for a moment. */
class Rereader {
  readonly #read = new Map<Piece, AixmDocument>();
  readonly #indexes = new Map<FileParts, ReadonlyMap<string, Piece>>();

  document(piece: Piece): AixmDocument {
    const document = this.#read.get(piece) ?? reread(piece);
    this.#read.delete(piece);
    this.#read.set(piece, document);
    for (const oldest of this.#read.keys()) {
      if (this.#read.size <= MOST_READ) {
        break;
      }
      this.#read.delete(oldest);
    }
    return document;
  }

  /** The piece of a file that has a `gml:id`. */
  async pieceWith(id: string, file: FileParts, pace: Pace): Promise<Piece | undefined> {
    let index = this.#indexes.get(file);
    if (index === undefined) {
      const found = new Map<string, Piece>();
      for (const piece of file.pieces) {
        for (const [, name = ""] of textOf(piece).matchAll(/:id\s*=\s*["']([^"']*)["']/g)) {
          found.set(name, piece);
        }
        await pace.rest();
      }
      this.#indexes.set(file, found);
      index = found;
    }
    return index.get(id);
  }
}

export class Archive {
  readonly #convert: (joined: Joined) => Converted;
  readonly #files = new Map<ArchiveFile, FileParts>();
  readonly #known = new Map<string, Known>();
  /** What has to be converted again, by the key. */
  readonly #waiting = new Set<string>();
  /** What had a link that led nowhere. It can lead somewhere when more is read. */
  readonly #unlinked = new Set<string>();
  #hasGrown = false;

  /** @param convert - Makes the items of a feature. */
  constructor(convert: (joined: Joined) => Converted) {
    this.#convert = convert;
  }

  /**
   * Adds a piece, and converts the features that are only in it. The others wait for {@link settle}, and
   * are until then as they were before.
   */
  add(piece: Piece, document: AixmDocument): void {
    const file = this.#partsOf(piece.file);
    file.pieces.push(piece);
    this.#hasGrown = true;
    const here = new Map<string, Member[]>();
    for (const [index, member] of document.message.hasMember.entries()) {
      const key = keyOf(member, piece.file.id);
      if (key !== undefined) {
        file.keys.add(key);
        const known = this.#known.get(key) ?? { places: [], converted: NOTHING };
        known.places.push({ piece, index });
        this.#known.set(key, known);
        here.set(key, [...(here.get(key) ?? []), member]);
      }
    }
    for (const [key, members] of here) {
      const known = this.#known.get(key);
      if (known?.places.length !== members.length || !file.isShown) {
        this.#waiting.add(key);
        continue;
      }
      known.converted = this.#convert({ key, file: piece.file.id, document, members, others: [] });
      if (known.converted.missing.length > 0) {
        this.#waiting.add(key);
      }
    }
  }

  /** Shows what is in a file, or hides it, also what it changes. */
  show(file: ArchiveFile, isShown: boolean): void {
    const parts = this.#partsOf(file);
    if (parts.isShown !== isShown) {
      parts.isShown = isShown;
      this.#wait(parts.keys);
    }
  }

  /** Forgets a file. */
  remove(file: ArchiveFile): void {
    const parts = this.#files.get(file);
    this.#files.delete(file);
    for (const key of parts?.keys ?? []) {
      const known = this.#known.get(key);
      const others = known?.places.filter(({ piece }) => piece.file !== file) ?? [];
      if (known === undefined || others.length === 0) {
        this.#known.delete(key);
        this.#waiting.delete(key);
        this.#unlinked.delete(key);
      } else {
        this.#known.set(key, { ...known, places: others });
        this.#waiting.add(key);
      }
    }
  }

  /** Converts all that waits, in steps, so that it can be stopped. What is left waits for the next time. */
  async settle(signal: AbortSignal): Promise<void> {
    if (this.#hasGrown) {
      this.#hasGrown = false;
      this.#wait(this.#unlinked);
      this.#unlinked.clear();
    }
    const reader = new Rereader();
    const pace = new Pace(signal);
    for (const key of this.#waiting) {
      const known = this.#known.get(key);
      if (known === undefined) {
        this.#waiting.delete(key);
        continue;
      }
      const converted = await this.#joined(key, known.places, reader, pace);
      // It can have changed while links were looked for.
      if (this.#known.get(key) === known) {
        known.converted = converted;
        this.#waiting.delete(key);
      }
      if (converted.missing.length > 0) {
        this.#unlinked.add(key);
      }
      await pace.restIfTired();
    }
  }

  /** What there is now, in the order in which it was read. */
  *items(): Generator<Item, void, undefined> {
    for (const { converted } of this.#known.values()) {
      yield* converted.items;
    }
  }

  /** What a file says something of. */
  featuresOf(file: ArchiveFile): readonly Converted[] {
    return [...(this.#files.get(file)?.keys ?? [])].flatMap(
      (key) => this.#known.get(key)?.converted ?? [],
    );
  }

  /** How many features a file has. */
  countOf(file: ArchiveFile): number {
    return this.#files.get(file)?.keys.size ?? 0;
  }

  async #joined(
    key: string,
    places: readonly Place[],
    reader: Rereader,
    pace: Pace,
  ): Promise<Converted> {
    const shown = places.filter(({ piece }) => this.#files.get(piece.file)?.isShown);
    const documents = shown.map(({ piece, index }) => {
      const document = reader.document(piece);
      return { piece, document, member: document.message.hasMember[index] };
    });
    // The parser has types of its own for each version, so only members of the same one fit.
    const versions = [...new Set(documents.map(({ document }) => document.version))];
    const all: Converted[] = [];
    for (const version of versions) {
      const own = documents.filter(({ document }) => document.version === version);
      const [first] = own;
      if (first === undefined) {
        continue;
      }
      const { document, piece } = first;
      const members = own.flatMap(({ member }) => member ?? []);
      const joined = { key, file: piece.file.id, document, members };
      const converted = this.#convert({ ...joined, others: [] });
      if (converted.missing.length > 0) {
        const linked = new Set<Piece>();
        for (const from of new Set(own.map((one) => one.piece.file))) {
          for (const id of converted.missing) {
            const found = await reader.pieceWith(id, this.#partsOf(from), pace);
            if (found !== undefined) {
              linked.add(found);
            }
          }
        }
        const others = [...linked].flatMap((found): readonly Member[] =>
          [...reader.document(found).message.hasMember].filter(
            (one) => keyOf(one, found.file.id) !== key,
          ),
        );
        all.push(others.length === 0 ? converted : this.#convert({ ...joined, others }));
        continue;
      }
      all.push(converted);
    }
    return {
      items: all.flatMap(({ items }) => items),
      problems: all.reduce((sum, { problems }) => sum + problems, 0),
      missing: all.flatMap(({ missing }) => missing),
    };
  }

  #partsOf(file: ArchiveFile): FileParts {
    const parts = this.#files.get(file) ?? { pieces: [], keys: new Set(), isShown: true };
    this.#files.set(file, parts);
    return parts;
  }

  #wait(keys: Iterable<string>): void {
    for (const key of keys) {
      this.#waiting.add(key);
    }
  }
}
