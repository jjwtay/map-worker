import { describe, expect, it } from "vitest";

import { KmlTree } from "../../examples/kml/worker/tree.ts";

/** A file with the folder `a` (two areas), which is open, the folder `b` (a line in `c`), and a point. */
function example() {
  const tree = new KmlTree("file.kml");
  const folder = (name: string, parent = tree.root, open = false) =>
    tree.add(parent, { name, kind: "folder", container: true, open });
  const a = folder("a", tree.root, true);
  const a1 = tree.add(a, { name: "a1", kind: "area" });
  tree.add(a, { name: "a2", kind: "area", shown: false });
  const b = folder("b");
  const c = folder("c", b, true);
  const c1 = tree.add(c, { name: "c1", kind: "line" });
  tree.add(tree.root, { name: "overlay", kind: "other" });
  tree.add(tree.root, { name: "p", kind: "point" });
  return { tree, a, a1, b, c, c1 };
}

const names = (tree: KmlTree, offset = 0, limit = 100) =>
  tree.slice(offset, limit).map(({ name, depth }) => `${depth}${name}`);
const shown = (tree: KmlTree) =>
  Object.fromEntries(tree.slice(0, 100).map((row) => [row.name, row.shown]));

describe("KmlTree", () => {
  it("has the rows of what is open", () => {
    const { tree } = example();
    expect(names(tree)).toEqual(["0file.kml", "1a", "2a1", "2a2", "1b", "1overlay", "1p"]);
    expect(tree.rows).toBe(7);
  });

  it("counts the rows of what is opened and closed, also inside of what is closed", () => {
    const { tree, a, b, c } = example();
    tree.setOpen(b, true);
    expect(names(tree).slice(4, 7)).toEqual(["1b", "2c", "3c1"]);
    expect(tree.rows).toBe(9);
    tree.setOpen(b, false);
    tree.setOpen(c, false);
    expect(tree.rows).toBe(7);
    tree.setOpen(b, true);
    expect(tree.rows).toBe(8);
    tree.setOpen(a, false);
    tree.setOpen(tree.root, false);
    expect(tree.rows).toBe(1);
    tree.setOpen(tree.root, true);
    expect(tree.rows).toBe(names(tree).length);
  });

  it("gives every part of the rows", () => {
    const { tree, b } = example();
    tree.setOpen(b, true);
    const all = names(tree);
    for (let offset = 0; offset <= all.length; offset += 1) {
      for (let limit = 0; limit <= all.length; limit += 1) {
        expect(names(tree, offset, limit)).toEqual(all.slice(offset, offset + limit));
      }
    }
  });

  it("adds rows while folders are closed", () => {
    const { tree, b, c } = example();
    tree.add(c, { name: "c2", kind: "line" });
    expect(tree.rows).toBe(7);
    tree.setOpen(b, true);
    expect(tree.rows).toBe(names(tree).length);
  });

  it("says what is shown of a folder", () => {
    expect(shown(example().tree)).toEqual({
      "file.kml": "some",
      a: "some",
      a1: "all",
      a2: "off",
      b: "all",
      overlay: "none",
      p: "all",
    });
  });

  it("shows and hides all in a folder, and says what has changed", () => {
    const { tree, a, a1, c1 } = example();
    expect(tree.setShown(a, true).map(({ name }) => name)).toEqual(["a2"]);
    expect(tree.setShown(a, true)).toEqual([]);
    expect(shown(tree)).toMatchObject({ "file.kml": "all", a: "all" });
    tree.setShown(a1, false);
    expect(shown(tree)).toMatchObject({ "file.kml": "some", a: "some", a1: "off" });
    tree.setShown(tree.root, false);
    expect(c1.shown).toBe(0);
    expect(shown(tree)).toMatchObject({ "file.kml": "off", a: "off", p: "off" });
  });
});
