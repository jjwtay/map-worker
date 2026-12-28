/**
 * A proxy for the server for development, since the Aviation Weather Center does not allow requests
 * of a page. It loads its files and nothing else.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

import type { Plugin } from "vite";

const PATH = "/proxy";
const FILES = /^https:\/\/aviationweather\.gov\/data\/cache\/[a-z]+\.cache\.xml\.gz$/;
const LIMIT = 50_000;

/** The file that a request asks for, or nothing when this does not load it. */
export function weatherFile(request: string): string | undefined {
  const link = new URL(request, "http://localhost").searchParams.get("url") ?? "";
  return FILES.test(link) ? link : undefined;
}

async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const link = weatherFile(request.url ?? "");
  // Other sites that are open in the same browser must not use it.
  if (request.headers["sec-fetch-site"] !== "same-origin" || link === undefined) {
    response.writeHead(403).end();
    return;
  }
  try {
    const file = await fetch(link, { redirect: "error", signal: AbortSignal.timeout(LIMIT) });
    const bytes = new Uint8Array(await file.arrayBuffer());
    response.writeHead(file.status, {
      "Content-Type": "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(bytes);
  } catch (error) {
    response.writeHead(502, { "Content-Type": "text/plain" });
    response.end(error instanceof Error ? error.message : String(error));
  }
}

export function weatherProxy(): Plugin {
  return {
    name: "weather-proxy",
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
