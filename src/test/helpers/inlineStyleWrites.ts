type InlineStyleProperty = 'transform' | 'translate' | 'width' | 'height' | 'zoom';

/**
 * Records the exact strings code assigns to these inline style properties. Reading `element.style`
 * back returns the CSS serialization, which (in browsers, and in jsdom since 31) rounds numbers to
 * six significant digits and canonicalizes values (`0` becomes `0px`, `0.4px 0px` becomes `0.4px`).
 * Geometry tests that compare solved placements to many decimal places read what the code wrote
 * instead. Install in `beforeEach`; call `restore` in `afterEach`.
 */
export function recordInlineStyleWrites(properties: readonly InlineStyleProperty[]) {
  // An element's own declaration class: jsdom's global `CSSStyleDeclaration` is not its prototype.
  const proto = Object.getPrototypeOf(document.createElement('div').style) as CSSStyleDeclaration;
  const written = new WeakMap<CSSStyleDeclaration, Map<InlineStyleProperty, string>>();
  const originals = properties.map((property) => {
    const descriptor = Object.getOwnPropertyDescriptor(proto, property);
    if (!descriptor?.set) throw new Error(`inline style has no '${property}' setter to record`);
    return [property, descriptor] as const;
  });
  for (const [property, descriptor] of originals) {
    Object.defineProperty(proto, property, {
      ...descriptor,
      set(this: CSSStyleDeclaration, value: string) {
        descriptor.set!.call(this, value);
        const values = written.get(this) ?? new Map<InlineStyleProperty, string>();
        values.set(property, String(value));
        written.set(this, values);
      },
    });
  }

  /** The value last assigned to `property` on `element`'s inline style. */
  const read = (element: HTMLElement, property: InlineStyleProperty): string => {
    const raw = written.get(element.style)?.get(property);
    const current = element.style[property];
    if (raw === undefined) {
      if (current === '') return '';
      throw new Error(`inline '${property}' was set without its property setter: ${current}`);
    }
    // A write through cssText or setProperty bypasses the recorder; refuse a stale value.
    const probe = document.createElement('div').style;
    probe[property] = raw;
    if (probe[property] !== current) {
      throw new Error(`inline '${property}' changed without its property setter: wrote ${raw}, now ${current}`);
    }
    return raw;
  };
  const restore = () => {
    for (const [property, descriptor] of originals) Object.defineProperty(proto, property, descriptor);
  };
  return { read, restore };
}
