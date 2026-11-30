import { useEffect } from 'react';
import { SIMULATION_START_TICK } from '../core/constants';
import type { EncounterOutcome } from '../core/encounters/outcome';
import type { SceneState } from './useRouting';

export interface LeaveSiteGuardInput {
  readonly sceneKind: SceneState['kind'];
  readonly outcomePhase: EncounterOutcome['phase'];
  /** The player has died or a fail condition is set: the run is over, as the death dialog shows. */
  readonly playerFailed: boolean;
  /** A replay is being watched. Taking it over ends replay mode, so the resumed run counts again. */
  readonly replaying: boolean;
  readonly currentTick: number;
}

/**
 * A live fight run that leaving the page would throw away: an encounter (not the lobby or a
 * loading scene) past its start tick, so setup and start positioning do not count, with no
 * outcome yet (a resolving or won fight and a death are over) and not a replay being watched.
 */
export function isFightInProgress(input: LeaveSiteGuardInput): boolean {
  return (
    input.sceneKind === 'encounter' &&
    !input.replaying &&
    input.outcomePhase === 'active' &&
    !input.playerFailed &&
    input.currentTick > SIMULATION_START_TICK
  );
}

function confirmLeave(event: BeforeUnloadEvent): void {
  event.preventDefault();
  // Older browsers show the prompt only for a set `returnValue`; its text is never shown.
  event.returnValue = '';
}

/**
 * While a fight is in progress, ask the browser for its own "Leave site?" prompt before the page
 * unloads. A normal tab never lets the page cancel Ctrl+W, so this is the fallback for it, for
 * closing the tab and for a reload; the prompt text cannot be customised. Ctrl+R never reaches it,
 * since the restart hotkey cancels that reload.
 */
export function useLeaveSiteGuard(input: LeaveSiteGuardInput): void {
  const active = isFightInProgress(input);
  useEffect(() => {
    if (!active) return;
    window.addEventListener('beforeunload', confirmLeave);
    return () => window.removeEventListener('beforeunload', confirmLeave);
  }, [active]);
}
