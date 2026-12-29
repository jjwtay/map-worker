/** How the loading goes, for people. */
import type { CapAlertsStatus } from "@map-worker/cap-alerts";

const timeOf = (iso: string): string =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function statusText(status: CapAlertsStatus): string {
  switch (status.type) {
    case "loading": {
      const { alerts, missing } = status;
      return missing === undefined ? "Loading…" : `${alerts} alerts, ${missing} still to load…`;
    }
    case "loaded": {
      const { alerts, withoutShape, problems, shapesProblem, loadedAt } = status;
      return [
        `${alerts} alerts, loaded at ${timeOf(loadedAt)}.`,
        withoutShape > 0 && `${withoutShape} not on the map.`,
        problems > 0 && `${problems} not readable.`,
        shapesProblem,
      ]
        .filter(Boolean)
        .join(" ");
    }
    case "failed": {
      const { alerts, loadedAt, message, retryAt } = status;
      const old =
        loadedAt === undefined
          ? "Nothing is loaded"
          : `OLD: ${alerts} alerts from ${timeOf(loadedAt)}`;
      return `${old}. ${message}. Next try at ${timeOf(retryAt)}.`;
    }
  }
}
