import { MOUSE_BUTTON_BIT } from './keyState';

/**
 * `MouseEvent.buttons` bits of every button that can hold a camera drag. The side buttons (Mouse 4 and
 * 5) stay out of `MOUSE_BUTTON_BIT`, whose mask the held-button display and replays share.
 */
export const CAMERA_DRAG_BUTTON_BIT = { ...MOUSE_BUTTON_BIT, back: 8, forward: 16 } as const;

export type CameraDragButton = keyof typeof CAMERA_DRAG_BUTTON_BIT;

/** The buttons whose drag turns the camera from anywhere in the window, not only from a press on the scene. */
export const WINDOW_DRAG_BUTTON_MASK =
  CAMERA_DRAG_BUTTON_BIT.middle | CAMERA_DRAG_BUTTON_BIT.back | CAMERA_DRAG_BUTTON_BIT.forward;

/**
 * The button really pressed. macOS Firefox reports Ctrl+left-click as button 2 with only the left bit
 * set in `buttons` (Mozilla bug 1837973); Chrome and Safari already report button 0. Treat it as the
 * left press it is, ignoring other held buttons such as a middle drag.
 */
export function pressedMouseButton(e: Pick<MouseEvent, 'button' | 'buttons' | 'ctrlKey'>): number {
  const { left, right } = MOUSE_BUTTON_BIT;
  return e.button === 2 && e.ctrlKey && (e.buttons & (left | right)) === left ? 0 : e.button;
}
