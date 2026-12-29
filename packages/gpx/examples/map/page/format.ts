/** Numbers as people read them. */
const whole = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const tenth = new Intl.NumberFormat("en", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const clock = new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit", hour12: false });
const day = new Intl.DateTimeFormat("en", { dateStyle: "medium" });

export const kilometers = (meters: number): string => `${tenth.format(meters / 1000)} km`;
export const meters = (value: number): string => `${whole.format(value)} m`;
export const beats = (value: number): string => `${whole.format(value)} bpm`;
export const timeOf = (milliseconds: number): string => clock.format(milliseconds);
export const dateOf = (date: string): string => day.format(new Date(date));

export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}\u00A0h`;
}
