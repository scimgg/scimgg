import { MOUSE_BUTTON_BIT } from './keyState';

/**
 * The button really pressed. macOS Firefox reports Ctrl+left-click as button 2 with only the left bit
 * set in `buttons` (Mozilla bug 1837973); Chrome and Safari already report button 0. Treat it as the
 * left press it is, ignoring other held buttons such as a middle drag.
 */
export function pressedMouseButton(e: Pick<MouseEvent, 'button' | 'buttons' | 'ctrlKey'>): number {
  const { left, right } = MOUSE_BUTTON_BIT;
  return e.button === 2 && e.ctrlKey && (e.buttons & (left | right)) === left ? 0 : e.button;
}
