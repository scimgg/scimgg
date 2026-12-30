import { type PointerEvent as ReactPointerEvent, useEffect, useRef, type WheelEvent } from 'react';
import { listenCompatMouseSwallow, TOUCH_SLOP_PX } from '../input/touchHold';

/** Twice the slop, so a sloppy tap that just leaves its press does not turn the roster. */
const SWIPE_PX = TOUCH_SLOP_PX * 2;
/** Horizontal travel must beat vertical by this much; a diagonal selects nothing. */
const HORIZONTAL_BIAS = 1.5;

/**
 * A drag on a statue or the open floor travels one frame, only on release. Sliding
 * back calls it off. Leave the rail, search results and setup controls to their owners.
 */
export function useLobbySwipe(enabled: boolean, onStep: (delta: number) => void) {
  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  const wheel = useRef({ last: -Infinity, travel: 0, stepped: false });
  const beginRef = useRef<((down: PointerEvent) => void) | undefined>(undefined);

  useEffect(() => {
    if (!enabled) return;
    const swallow = listenCompatMouseSwallow(['click']);
    let stop = () => {};

    beginRef.current = (down) => {
      stop();
      const { pointerId, clientX: x, clientY: y } = down;
      let traveled = false;
      let multitouch = false;
      const track = (e: PointerEvent) => {
        if (e.pointerId === pointerId && Math.hypot(e.clientX - x, e.clientY - y) >= TOUCH_SLOP_PX) traveled = true;
      };
      const onOtherDown = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) multitouch = true;
      };
      const onUp = (e: PointerEvent) => {
        if (e.pointerId !== pointerId) return;
        track(e);
        stop();
        if (!traveled && !multitouch) return;
        // No longer a tap, so its click must not activate the element it started on.
        swallow.arm();
        const dx = e.clientX - x;
        if (multitouch || Math.abs(dx) < SWIPE_PX || Math.abs(dx) < HORIZONTAL_BIAS * Math.abs(e.clientY - y)) return;
        onStepRef.current(dx < 0 ? 1 : -1);
      };
      const onCancel = (e: PointerEvent) => {
        if (e.pointerId === pointerId) stop();
      };
      stop = () => {
        window.removeEventListener('pointerdown', onOtherDown, true);
        window.removeEventListener('pointermove', track);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
        window.removeEventListener('blur', stop);
      };
      window.addEventListener('pointerdown', onOtherDown, true);
      window.addEventListener('pointermove', track);
      // Bubble, not capture: a step can unmount the pressed element, which must first see its
      // own release to clear its pressed state.
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onCancel);
      window.addEventListener('blur', stop);
    };

    return () => {
      beginRef.current = undefined;
      stop();
      swallow.dispose();
    };
  }, [enabled]);

  return {
    onPointerDown: ({ nativeEvent, target }: ReactPointerEvent) => {
      // A second finger is not primary: it ends the first one's swipe and never starts its own.
      if (!nativeEvent.isPrimary || nativeEvent.button !== 0) return;
      if ((target as Element).closest('.lobby-explore__world')) beginRef.current?.(nativeEvent);
    },
    onWheel: (event: WheelEvent) => {
      if (!enabled || event.ctrlKey) return;
      const { deltaX, deltaY, deltaMode, timeStamp } = event;
      const distance = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
      if (!distance) return;
      // Ignore the inertial tail of a trackpad gesture. A reversal starts a new one.
      const state = wheel.current;
      if (timeStamp - state.last > 140 || state.travel * distance < 0) {
        state.travel = 0;
        state.stepped = false;
      }
      state.last = timeStamp;
      state.travel += distance;
      if (!state.stepped && (deltaMode > 0 || Math.abs(state.travel) >= 24)) {
        state.stepped = true;
        onStep(Math.sign(distance));
      }
    },
  };
}
