/** Files that link to each other, for tests. */
import type { KmlNode } from "@map-worker/kml";
import { Web } from "@map-worker/toolkit/loading";
import { afterEach, expect, vi } from "vitest";

import { LoadedFile } from "../src/internal/loaded-file.ts";
import type { TreeNode } from "../src/internal/tree-node.ts";

export const kml = (content: string): string =>
  `<kml xmlns="http://www.opengis.net/kml/2.2"><Document>${content}</Document></kml>`;
export const point = (name: string, more = ""): string =>
  `<Placemark><name>${name}</name>${more}<Point><coordinates>1,2</coordinates></Point></Placemark>`;
export const link = (name: string, href: string, more = ""): string =>
  `<NetworkLink><name>${name}</name>${more}<Link><href>${href}</href></Link></NetworkLink>`;
export const HIDDEN = "<visibility>0</visibility>";
export const WORLD = [-180, -90, 180, 90] as const;
export const { signal } = new AbortController();
export const A = "https://a.example/maps/a.kml";

export const styled = (href: string): string =>
  `<Style><IconStyle><Icon><href>${href}</href></Icon></IconStyle></Style>`;

export const at = (name: string, x: number): string =>
  `<Placemark><name>${name}</name><Point><coordinates>${x},0</coordinates></Point></Placemark>`;

export type Files = Readonly<Record<string, string | Uint8Array<ArrayBuffer>>>;

/** Answers downloads with files by their addresses, and keeps what was asked for. */
export function serve(files: Files): string[] {
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(`${url}`);
    const content = files[`${url}`];
    return content === undefined ? new Response("", { status: 404 }) : new Response(content);
  });
  return asked;
}

afterEach(() => vi.unstubAllGlobals());

/** The name of each node, with its depth and the state of its link. */
export const rows = (file: LoadedFile): readonly string[] => {
  const visit = ({ node, name, link: state }: KmlNode, depth: number): readonly string[] => [
    `${depth} ${name}${state === undefined ? "" : ` (${state.type})`}`,
    ...file.nodes(node, 0, 9999).nodes.flatMap((child) => visit(child, depth + 1)),
  ];
  return file.nodes(0, 0, 9999).nodes.flatMap((child) => visit(child, 0));
};
export const all = (file: LoadedFile, node = 0): readonly KmlNode[] =>
  file.nodes(node, 0, 9999).nodes.flatMap((child) => [child, ...all(file, child.node)]);
export const nodeOf = (file: LoadedFile, name: string): KmlNode => {
  const found = all(file).find((node) => node.name === name);
  if (found === undefined) throw new Error(`no node "${name}"`);
  return found;
};
export const settled = async (file: LoadedFile): Promise<void> =>
  vi.waitFor(() => expect(all(file).filter((one) => one.link?.type === "loading")).toEqual([]), {
    timeout: 5000,
  });

interface LoadOptions {
  readonly followsLinks?: boolean;
  readonly onLinks?: Parameters<LoadedFile["load"]>[1];
  readonly web?: Web;
  readonly maxBytes?: number;
}

export async function load(
  data: string | Uint8Array<ArrayBuffer>,
  { followsLinks = true, onLinks, web = new Web(), maxBytes = 1e9 }: LoadOptions = {},
): Promise<LoadedFile> {
  const isAddress = typeof data === "string" && data.startsWith("https:");
  const source = { name: "file", data: isAddress ? data : new Blob([data]) };
  const file = new LoadedFile(source, { web, followsLinks, maxBytes });
  await file.load(() => {}, onLinks);
  await settled(file);
  return file;
}
export const show = (file: LoadedFile, name: string, shown: boolean): readonly TreeNode[] =>
  file.show(file.node(nodeOf(file, name).node), shown);
