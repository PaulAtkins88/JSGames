/** The element with this id, checked to be of `type`. Throws when the page is missing it, so a markup slip fails loudly. */
export function byId<T extends HTMLElement>(id: string, type: abstract new () => T): T {
  const element = document.getElementById(id);
  if (!(element instanceof type)) {
    throw new Error(`Missing or wrong element type: #${id}`);
  }
  return element;
}
