/** Chooses which texts are drawn, and where, so that none covers another text or a symbol. */
import type { BoundingBox } from "@map-worker/core/plugin";
import {
  type LabelPlace,
  type Position,
  projectionOf,
  type Scale,
  type Size,
} from "@map-worker/toolkit/drawing";

interface Owner {
  readonly id: string;
  /** With line breaks. It can be empty: a symbol still needs its room then. */
  readonly text: string;
  /** The lower one goes first. */
  readonly order: number;
}

/** A symbol, whose text is beside it. */
interface SymbolOwner extends Owner {
  /** In degrees. */
  readonly at: Position;
  /** Where its image is, in pixels from the place: left, top, right and bottom. */
  readonly box: readonly [left: number, top: number, right: number, bottom: number];
}

/** An area or a line, whose text is in it, or on it. */
interface AreaOwner extends Owner {
  readonly label: LabelPlace;
}

/** Something that has a text. */
export type TextOwner = SymbolOwner | AreaOwner;

/** Where the middle of a text is. */
export interface TextPlace {
  /** In degrees. */
  readonly at: Position;
  /** So many pixels to the right of it. */
  readonly x: number;
  /** So many pixels below it. */
  readonly y: number;
}

/** Between a symbol and its text, in pixels. */
const GAP = 2;
/** The side of the squares in which others are looked for, in pixels. Most texts are not longer. */
const CELL = 64;

/** Left, top, right and bottom. */
type Box = BoundingBox;

/** The room that is taken. */
class Taken {
  readonly #cells = new Map<string, Box[]>();

  add(box: Box): void {
    for (const key of this.#keysOf(box)) {
      const cell = this.#cells.get(key);
      if (cell === undefined) {
        this.#cells.set(key, [box]);
      } else {
        cell.push(box);
      }
    }
  }

  isFree(box: Box): boolean {
    const [left, top, right, bottom] = box;
    return this.#keysOf(box).every((key) =>
      (this.#cells.get(key) ?? []).every(
        (other) => other[0] >= right || other[2] <= left || other[1] >= bottom || other[3] <= top,
      ),
    );
  }

  #keysOf([left, top, right, bottom]: Box): readonly string[] {
    const keys: string[] = [];
    for (let column = Math.floor(left / CELL); column <= Math.floor(right / CELL); column += 1) {
      for (let row = Math.floor(top / CELL); row <= Math.floor(bottom / CELL); row += 1) {
        keys.push(`${column} ${row}`);
      }
    }
    return keys;
  }
}

const around = (x: number, y: number, { width, height }: Size): Box => [
  x - width / 2,
  y - height / 2,
  x + width / 2,
  y + height / 2,
];

/** To the right of a symbol, to the left, above and below. */
function beside({ at, box }: SymbolOwner, { width, height }: Size): readonly TextPlace[] {
  const [left, top, right, bottom] = box;
  const [middleX, middleY] = [(left + right) / 2, (top + bottom) / 2];
  return [
    { at, x: right + GAP + width / 2, y: middleY },
    { at, x: left - GAP - width / 2, y: middleY },
    { at, x: middleX, y: top - GAP - height / 2 },
    { at, x: middleX, y: bottom + GAP + height / 2 },
  ];
}

const byOrder = (a: TextOwner, b: TextOwner): number =>
  a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Places the texts of **all** features of a layer at a scale, and not only of those in an image, so that
 * the images beside each other fit.
 *
 * @returns The places by the ids of the owners. One without room is not there.
 */
export function placeTexts(
  owners: readonly TextOwner[],
  scale: Scale,
  sizeOf: (text: string) => Size,
): ReadonlyMap<string, TextPlace> {
  const { project, projectBox } = projectionOf(scale);
  const { resolution } = scale;
  const toPixels = (place: Position): Position => {
    const [x, y] = project(...place);
    return [x / resolution, -y / resolution];
  };
  const taken = new Taken();
  for (const owner of owners) {
    if ("at" in owner) {
      const [x, y] = toPixels(owner.at);
      const [left, top, right, bottom] = owner.box;
      taken.add([x + left, y + top, x + right, y + bottom]);
    }
  }

  /** Whether an area has room for its text, which a line does not need across it. */
  const fits = ({ label: { box, isLine } }: AreaOwner, size: Size, text: Box): boolean => {
    const [west, south, east, north] = projectBox(box);
    const [left, right] = [west / resolution, east / resolution];
    const [top, bottom] = [-north / resolution, -south / resolution];
    return isLine
      ? size.width <= Math.max(right - left, bottom - top)
      : text[0] >= left && text[2] <= right && text[1] >= top && text[3] <= bottom;
  };

  const found = new Map<string, TextPlace>();
  for (const owner of owners.toSorted(byOrder)) {
    if (owner.text === "") {
      continue;
    }
    const size = sizeOf(owner.text);
    const places =
      "at" in owner ? beside(owner, size) : owner.label.places.map((at) => ({ at, x: 0, y: 0 }));
    for (const place of places) {
      const [x, y] = toPixels(place.at);
      const box = around(x + place.x, y + place.y, size);
      if (("at" in owner || fits(owner, size, box)) && taken.isFree(box)) {
        taken.add(box);
        found.set(owner.id, place);
        break;
      }
    }
  }
  return found;
}
