import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PluginKeybindAction } from '../data/pluginKeybinds';
import { isCapturingKeybind } from '../input/keybindCapture';
import { isEditableTarget } from '../input/keyState';
import { matchesHotkey } from '../util/hotkey';
import { TICK_CYCLE_DEFAULT_ORIGIN } from '../util/tickColor';
import { getEffectivePluginKeybinds } from './keybindStore';
import { handleOverlayClose } from './useEscapeLayer';
import { useUnifiedKeybinds } from './useUnifiedKeybinds';

/** The tick a plugin's cycle counts from: its reset key makes the current tick the cycle's first. */
export function useTickCycleOrigin(
  resetAction: PluginKeybindAction,
  enabled: boolean,
  currentTick: number,
  timelineKey?: string,
): number {
  const [origin, setOrigin] = useState(TICK_CYCLE_DEFAULT_ORIGIN);
  const store = useUnifiedKeybinds();
  const resetKey = useMemo(() => getEffectivePluginKeybinds(store)[resetAction], [store, resetAction]);

  // Read inside the listener so a per-tick value never re-subscribes it.
  const currentTickRef = useRef(currentTick);
  currentTickRef.current = currentTick;

  const previousRef = useRef({ tick: currentTick, timelineKey });
  // Before paint, so a new timeline never shows the old one's count.
  useLayoutEffect(() => {
    const previous = previousRef.current;
    // The origin belongs to the timeline it was set on: a restart rewinds the tick counter, and
    // entering or leaving a replay changes the key.
    if (currentTick < previous.tick || timelineKey !== previous.timelineKey) setOrigin(TICK_CYCLE_DEFAULT_ORIGIN);
    previousRef.current = { tick: currentTick, timelineKey };
  }, [currentTick, timelineKey]);

  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (handleOverlayClose(event) || isEditableTarget(event.target) || isCapturingKeybind()) return;
      if (!matchesHotkey(event, resetKey)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) setOrigin(currentTickRef.current);
    };
    // After nested controls and overlay arbitration, before window-level game shortcuts.
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [enabled, resetKey]);

  return origin;
}
