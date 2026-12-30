import { describe, expect, it } from "vitest";

import { allIn } from "../src/internal/tree-node.ts";
import { KmlTree } from "../src/internal/tree.ts";

/** A file with the folder `a` (two areas), the folder `b` (a line in `c`), and a point. */
function example() {
  const tree = new KmlTree("file");
  const folder = (name: string, parent = tree.root, open = false) =>
    tree.add(parent, { name, kind: "folder", container: true, open });
  const a = folder("a", tree.root, true);
  const a1 = tree.add(a, { name: "a1", kind: "area" });
  tree.add(a, { name: "a2", kind: "area", shown: false });
  const b = folder("b");
  const c = folder("c", b);
  const c1 = tree.add(c, { name: "c1", kind: "line" });
  tree.add(tree.root, { name: "overlay", kind: "other" });
  tree.add(tree.root, { name: "p", kind: "point" });
  return { tree, a, a1, b, c1 };
}

const shown = ({ root }: KmlTree) =>
  Object.fromEntries(
    [root, ...(root.children ?? []), ...(root.children?.[0]?.children ?? [])].map((node) => [
      node.name,
      KmlTree.describe(node).shown,
    ]),
  );

describe("KmlTree", () => {
  it("describes a node without what is in it", () => {
    const { tree, a, b, c1 } = example();
    expect(KmlTree.describe(tree.root)).toEqual({
      node: 0,
      name: "file",
      kind: "file",
      shown: "some",
      children: 4,
      shapes: 4,
      open: true,
    });
    expect(KmlTree.describe(a)).toMatchObject({ children: 2, shapes: 2, open: true });
    expect(KmlTree.describe(b)).toMatchObject({ children: 1, shapes: 1, open: false });
    expect(KmlTree.describe(c1)).toMatchObject({ children: 0, shapes: 1, open: false });
    expect(tree.get(c1.id)).toBe(c1);
  });

  it("says what is shown of a folder", () => {
    expect(shown(example().tree)).toEqual({
      file: "some",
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
    expect(shown(tree)).toMatchObject({ file: "all", a: "all" });
    tree.setShown(a1, false);
    expect(shown(tree)).toMatchObject({ file: "some", a: "some", a1: "off" });
    tree.setShown(tree.root, false);
    expect(c1.shown).toBe(0);
    expect(shown(tree)).toMatchObject({ file: "off", a: "off", p: "off" });
  });

  it("finds all that is in a folder", () => {
    const { tree, b, c1 } = example();
    expect([...allIn(b)]).toContain(c1);
    expect(
      [...allIn(tree.root)].filter(({ children }) => !children).map(({ name }) => name),
    ).toEqual(expect.arrayContaining(["a1", "a2", "c1", "p"]));
  });
});
