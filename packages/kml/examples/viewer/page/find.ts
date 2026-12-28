/** Finds an element of the page, and fails when it is not there. */
export function find<T extends Element>(
  selector: string,
  type: abstract new (...args: never[]) => T,
): T {
  const element = document.querySelector(selector);
  if (!(element instanceof type)) {
    throw new TypeError(`There is no ${selector} that is a ${type.name}`);
  }
  return element;
}
