/**
 * Public API entry point for @map-worker/cap-alerts. Re-exports only.
 */
export { capAlerts, type CapAlertsOptions } from "./internal/cap-alerts.js";
export type {
  CapAlertsContract,
  CapAlertsFetcher,
  CapAlertsLayer,
  CapAlertsStatus,
  CapAlertsWorkerOptions,
} from "./types.js";
