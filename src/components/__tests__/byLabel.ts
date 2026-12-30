/**
 * Finds a control by the label it carries itself (`aria-label`, else its text), for the helpers a
 * suite calls hundreds of times. `getByRole(…, { name })` computes styles and an accessible name for
 * every candidate under the root on each call, which was a third of some suites' time. Tests about
 * accessible names or roles still use the role queries.
 */

const HIDDEN = '[hidden], [aria-hidden="true"], [style*="display: none"], [style*="visibility: hidden"]';

const labelOf = (element: Element) =>
  (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The one shown element matching `selector` labeled `name`, or null; throws if there are several. */
export function queryByLabel(selector: string, name: string | RegExp, root: ParentNode = document): HTMLElement | null {
  const found = [...root.querySelectorAll<HTMLElement>(selector)].filter((element) => {
    const label = labelOf(element);
    return (typeof name === 'string' ? label === name : name.test(label)) && !element.closest(HIDDEN);
  });
  if (found.length > 1) throw new Error(`${found.length} elements match ${selector} labeled ${name}`);
  return found[0] ?? null;
}

/** `queryByLabel`, failing with the labels there are when none matches. */
export function getByLabel(selector: string, name: string | RegExp, root: ParentNode = document): HTMLElement {
  const found = queryByLabel(selector, name, root);
  if (found) return found;
  const labels = [...root.querySelectorAll(selector)].map(labelOf);
  throw new Error(`No ${selector} labeled ${name}. There are: ${labels.join(' | ')}`);
}
