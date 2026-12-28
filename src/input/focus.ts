/** Takes focus off whatever holds it, so the next key goes to the game rather than to a field or button. */
export function blurFocusedElement(): void {
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
}

/**
 * Cancels a mousedown's default so the pressed control takes no focus. That default is also what takes
 * focus off the last control, so this does it here: a text field left focused would keep the game's
 * hotkeys, and a button would be pressed again by Space or Enter.
 */
export function pressWithoutFocus(e: Pick<Event, 'preventDefault'>): void {
  e.preventDefault();
  blurFocusedElement();
}
