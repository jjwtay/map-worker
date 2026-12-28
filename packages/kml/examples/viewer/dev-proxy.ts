/**
 * A proxy for the server for development, so that files can be loaded from sites that do not allow
 * it. It is for one person on one computer: do not put it on the web as it is.
 */
import { lookup } from "node:dns/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { BlockList, isIP } from "node:net";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";

import type { Plugin } from "vite";

const PATH = "/proxy";
const MOST_REDIRECTS = 5;

/** The addresses that are not on the web: of this computer, and of the network that it is in. */
const PRIVATE = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const) {
  PRIVATE.addSubnet(net, prefix, "ipv4");
}
// Only this block has addresses of the web, and these in it can lead to one of the above.
const PUBLIC_IPV6 = new BlockList();
PUBLIC_IPV6.addSubnet("2000::", 3, "ipv6");
PRIVATE.addSubnet("2002::", 16, "ipv6");
PRIVATE.addSubnet("2001::", 32, "ipv6");

export function isPublic(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !PRIVATE.check(address, "ipv4");
    case 6:
      return PUBLIC_IPV6.check(address, "ipv6") && !PRIVATE.check(address, "ipv6");
    default:
      return false;
  }
}

async function checked(link: string | URL, base?: URL): Promise<URL> {
  const url = new URL(link, base);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Only addresses of the web are possible");
  }
  const addresses = await lookup(url.hostname.replace(/^\[|\]$/g, ""), { all: true });
  if (!addresses.every(({ address }) => isPublic(address))) {
    throw new Error("Addresses of the local network are not possible");
  }
  return url;
}

async function load(link: string, signal: AbortSignal): Promise<Response> {
  let url = await checked(link);
  for (let count = 0; count <= MOST_REDIRECTS; count += 1) {
    const response = await fetch(url, { signal, redirect: "manual" });
    const next = response.headers.get("Location");
    if (response.status < 300 || response.status >= 400 || next === null) {
      return response;
    }
    await response.body?.cancel();
    // Each of them could lead into the local network.
    url = await checked(next, url);
  }
  throw new Error("There are too many redirects");
}

async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const link = new URL(request.url ?? "", "http://localhost").searchParams.get("url");
  // Other sites that are open in the same browser must not use it.
  if (request.headers["sec-fetch-site"] !== "same-origin" || link === null) {
    response.writeHead(403).end();
    return;
  }
  const control = new AbortController();
  response.on("close", () => control.abort());
  try {
    const { status, headers, body } = await load(link, control.signal);
    const length = headers.get("Content-Encoding") === null && headers.get("Content-Length");
    // Links that refresh when their file expires need these.
    const [cache, expires] = [headers.get("Cache-Control"), headers.get("Expires")];
    response.writeHead(status, {
      ...(cache !== null && { "Cache-Control": cache }),
      ...(expires !== null && { Expires: expires }),
      "Content-Type": headers.get("Content-Type") ?? "application/octet-stream",
      ...(length && { "Content-Length": length }),
      // Nothing from another site is to run as a page of this one.
      "Content-Disposition": "attachment",
      "X-Content-Type-Options": "nosniff",
    });
    if (body === null) {
      response.end();
    } else {
      await pipeline(Readable.fromWeb(body as ReadableStream<Uint8Array>), response);
    }
  } catch (error) {
    if (response.headersSent) {
      response.destroy();
    } else {
      response.writeHead(502, { "Content-Type": "text/plain" });
      response.end(error instanceof Error ? error.message : String(error));
    }
  }
}

export function devProxy(): Plugin {
  return {
    name: "kml-demo-proxy",
    apply: "serve",
    configureServer: ({ middlewares }) => {
      middlewares.use((request, response, next) => {
        if (request.url?.startsWith(`${PATH}?`) === true && request.method === "GET") {
          void answer(request, response);
        } else {
          next();
        }
      });
    },
  };
}
