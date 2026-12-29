/** Makes feeds and alerts as agencies send them. */

export interface TestAlert {
  readonly identifier?: string;
  readonly status?: string;
  readonly msgType?: string;
  /** The identifiers of the alerts that it replaces. */
  readonly replaces?: readonly string[];
  readonly event?: string;
  readonly severity?: string;
  readonly certainty?: string;
  /** In minutes from now, or `null` for none. */
  readonly endsIn?: number | null;
  /** West, south, east and north. Without it, there is only a code. */
  readonly box?: readonly [number, number, number, number] | null;
  /** The same alert in another language, by its code. */
  readonly translated?: Readonly<Record<string, string>>;
}

const SENDER = "alerts@example.com";
const SENT = "2026-12-28T00:00:00-00:00";

function infoOf(
  { severity = "Severe", certainty = "Likely", endsIn = 60, box = [-10, -10, 10, 10] }: TestAlert,
  event: string,
  language: string,
): string {
  const expires =
    endsIn === null
      ? ""
      : `<expires>${new Date(Date.now() + endsIn * 60_000).toISOString().replace(/\.\d+Z/, "-00:00")}</expires>`;
  const [west, south, east, north] = box ?? [];
  const polygon =
    box === null
      ? ""
      : `<polygon>${south},${west} ${south},${east} ${north},${east} ${north},${west} ${south},${west}</polygon>`;
  return `<info><language>${language}</language><category>Met</category><event>${event}</event>
    <urgency>Expected</urgency><severity>${severity}</severity><certainty>${certainty}</certainty>
    ${expires}<headline>${event} until later</headline>
    <area><areaDesc>Somewhere</areaDesc>${polygon}
    <geocode><valueName>UGC</valueName><value>MDC031</value></geocode></area></info>`;
}

export function alertXml(alert: TestAlert = {}): string {
  const { identifier = "1", status = "Actual", msgType = "Alert", replaces = [] } = alert;
  const { event = "Flood", translated = {} } = alert;
  const references = replaces.map((other) => `${SENDER},${other},${SENT}`).join(" ");
  return `<?xml version="1.0" encoding="UTF-8"?>
  <alert xmlns="urn:oasis:names:tc:emergency:cap:1.2"><identifier>${identifier}</identifier>
    <sender>${SENDER}</sender><sent>${SENT}</sent><status>${status}</status>
    <msgType>${msgType}</msgType><scope>Public</scope>
    ${references === "" ? "" : `<references>${references}</references>`}
    ${infoOf(alert, event, "en-US")}
    ${Object.entries(translated)
      .map(([language, text]) => infoOf(alert, text, language))
      .join("")}</alert>`;
}

/** A feed with links, each with the time of its last change. */
export const feedXml = (links: Readonly<Record<string, string>>): string =>
  `<?xml version="1.0" encoding="UTF-8"?><feed xmlns="http://www.w3.org/2005/Atom">
  <title>Alerts</title>${Object.entries(links)
    .map(
      ([link, updated]) =>
        `<entry><id>${link}</id><link href="${link}"/><updated>${updated}</updated></entry>`,
    )
    .join("")}</feed>`;
