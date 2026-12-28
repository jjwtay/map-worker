/** When the file of a network link is loaded again. */
import type { NetworkLink } from "./overlay.js";

/** What a link says of it. */
export type Refresh =
  | { readonly mode: "onInterval"; readonly interval: number }
  | { readonly mode: "onExpire" };

/** What the file itself and its server say of it. */
export interface Control {
  /** When the file is out of date, in milliseconds since 1970. */
  readonly expires?: number;
  /** The fewest seconds between two downloads. */
  readonly least?: number;
}

/** The shortest times, so that no file keeps a server or this computer busy: 10 seconds and a minute. */
const SHORTEST = { onInterval: 10_000, onExpire: 60_000 } as const;
/** A longer timer would end at once. */
const LONGEST = 2 ** 31 - 1;
/** The seconds of a link that does not say them, from KML. */
const USUAL_INTERVAL = 4;

/** The link in a `NetworkLink` of any version of KML. */
export function linkOf(link: NetworkLink) {
  return "AbstractLinkGroup" in link
    ? link.AbstractLinkGroup
    : "Link" in link || "Url" in link
      ? (link.Link ?? link.Url)
      : undefined;
}

export function refreshOf(link: NetworkLink): Refresh | undefined {
  const { refreshMode: mode, refreshInterval: interval = USUAL_INTERVAL } = linkOf(link) ?? {};
  return mode === "onInterval" ? { mode, interval } : mode === "onExpire" ? { mode } : undefined;
}

/** How many milliseconds from now a link is loaded again. Without an end, it is not. */
export function delayOf(
  refresh: Refresh,
  { expires, least = 0 }: Control,
  now: number,
  hasFailed: boolean,
): number | undefined {
  const wait =
    refresh.mode === "onInterval"
      ? refresh.interval * 1000
      : hasFailed
        ? 0
        : expires === undefined
          ? undefined
          : expires - now;
  return wait === undefined
    ? undefined
    : Math.min(Math.max(wait, SHORTEST[refresh.mode], least * 1000), LONGEST);
}

/** When an answer is out of date, as its headers say. A page may read both of them. */
export function expiryOf(headers: Headers, now: number): number | undefined {
  const cache = headers.get("Cache-Control") ?? "";
  if (/no-cache|no-store/i.test(cache)) {
    return now;
  }
  const seconds = /max-age\s*=\s*"?(\d+)/i.exec(cache)?.[1];
  if (seconds !== undefined) {
    return now + Number(seconds) * 1000;
  }
  const expires = headers.get("Expires");
  if (expires === null) {
    return undefined;
  }
  const time = Date.parse(expires);
  // Servers write 0 for what is out of date at once.
  return expires.trim() === "0" || Number.isNaN(time) ? now : time;
}
