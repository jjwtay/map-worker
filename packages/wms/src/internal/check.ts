/** Checks of options, before anything is sent. */

/** @throws RangeError with the message, when it is not valid. */
export function check(valid: boolean, message: string): void {
  if (!valid) {
    throw new RangeError(message);
  }
}

/** A color of WMS as CSS has it: `#RRGGBB`. */
export function cssColor(name: string, color: string): string {
  const digits = /^(?:#|0x)([0-9a-f]{6})$/i.exec(color)?.[1];
  if (digits === undefined) {
    throw new RangeError(`${name} has to be #RRGGBB or 0xRRGGBB, got "${color}"`);
  }
  return `#${digits}`;
}
