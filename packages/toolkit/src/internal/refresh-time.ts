const MINUTE = 60_000;

/**
 * Checks the option `refreshMinutes` of a plugin.
 *
 * @param minutes - How often to load.
 * @returns It in milliseconds.
 * @throws RangeError when it is less than a minute.
 */
export function refreshTime(minutes: number): number {
  if (!(minutes >= 1 && Number.isFinite(minutes))) {
    throw new RangeError("refreshMinutes has to be at least 1");
  }
  return minutes * MINUTE;
}
