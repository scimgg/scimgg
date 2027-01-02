/**
 * What the fight readouts show and what Practice edits, independent of how either is drawn. The
 * desktop Practice pane (launcher/PracticePane.tsx, its Stats tab) and the Mobile layout's tool
 * window (MobileToolWindow.tsx) render the same readouts and the same practice controls from these.
 */
import { useCallback, useMemo, useState } from 'react';
import { readoutTarget } from '../core/combat/readoutTarget';
import type { BossHpPreset, MechanicsToggleInfo } from '../core/encounters/types';
import type { SimulationEngine } from '../core/SimulationEngine';
import { npcDisplayName } from '../data/npcDisplayName';
import { encounterControlsForKind, raidScaleForKind } from '../encounters/modules';
import { THEME } from '../theme';
import type { NpcSnapshot, SimulationState } from '../types/simulation';
import { loadSetting, saveSetting } from '../util/storage';
import { measureDamage, measuredDps } from './measuredDps';

function hpFillColor(pct: number): string {
  return pct < 33 ? THEME.colors.danger : pct < 66 ? THEME.colors.warning : THEME.colors.success;
}

export interface HudReadouts {
  readonly currentTick: number;
  readonly playerHP: number;
  readonly maxHP: number;
  readonly hpPct: number;
  /** A 1px sliver whenever any HP remains, so 1 HP never reads as empty. */
  readonly hpHasFill: boolean;
  readonly hpColor: string;
  readonly targetNpc: NpcSnapshot | undefined;
  readonly targetName: string;
  readonly targetHpPct: number;
  readonly targetHasFill: boolean;
  readonly targetHpColor: string;
  readonly actualText: string;
  readonly expectedText: string;
  readonly maxHitText: string;
  /** `dps-lucky` / `dps-unlucky` against the expected rate, or ''. */
  readonly dpsLuckClass: string;
}

export function useHudReadouts({
  simulationState,
  engine,
  dpsProjection,
}: {
  readonly simulationState: SimulationState;
  readonly engine?: SimulationEngine;
  readonly dpsProjection?: ReturnType<SimulationEngine['getAdjustedTheoreticalDps']>;
}): HudReadouts {
  const { currentTick, playerHP, maxHP, damageHistory, playerAttackSpeed } = simulationState;

  const { attackTarget, lastAttackTarget, npcs } = simulationState;
  const targetNpc = useMemo(
    () => readoutTarget(npcs, { attackTarget, lastAttackTarget }, currentTick),
    [attackTarget, lastAttackTarget, npcs, currentTick],
  );

  const dpsResult = dpsProjection === undefined ? (engine?.getAdjustedTheoreticalDps() ?? null) : dpsProjection;

  // Split into two memos: the walk over the history only when a hit lands, the division each tick.
  const targetId = targetNpc?.id;

  // biome-ignore lint/correctness/useExhaustiveDependencies: the history only grows within a run and its array is replaced every tick, so its length and last entry stand for it. The length alone would keep another run's numbers when a replay or restart swaps in a history as long.
  const measured = useMemo(
    () => (targetId ? measureDamage(damageHistory, targetId, playerAttackSpeed) : null),
    [damageHistory.length, damageHistory.at(-1), targetId, playerAttackSpeed],
  );
  const perTargetDps = useMemo(
    () => (measured === null ? null : measuredDps(measured, currentTick)),
    [measured, currentTick],
  );

  const targetName = useMemo(() => (targetNpc ? npcDisplayName(targetNpc) : 'Target'), [targetNpc]);

  const hpPct = Math.max(0, Math.min(100, (playerHP / maxHP) * 100));
  const targetHpPct = targetNpc ? Math.max(0, Math.min(100, (targetNpc.hp / Math.max(1, targetNpc.maxHp)) * 100)) : 0;

  return {
    currentTick,
    playerHP,
    maxHP,
    hpPct,
    hpHasFill: playerHP > 0,
    hpColor: hpFillColor(hpPct),
    targetNpc,
    targetName,
    targetHpPct,
    targetHasFill: Boolean(targetNpc && targetNpc.hp > 0),
    targetHpColor: hpFillColor(targetHpPct),
    actualText: perTargetDps ? perTargetDps.actual.toFixed(2) : '—',
    expectedText: perTargetDps ? perTargetDps.expected.toFixed(2) : '—',
    maxHitText: dpsResult ? `${dpsResult.maxHit}` : '—',
    dpsLuckClass:
      perTargetDps && perTargetDps.expected > 0
        ? perTargetDps.actual >= perTargetDps.expected * 1.05
          ? 'dps-lucky'
          : perTargetDps.actual < perTargetDps.expected * 0.9
            ? 'dps-unlucky'
            : ''
        : '',
  };
}

/**
 * The raid scale the fight in progress was started at, whatever has been saved for the next one since; undefined
 * for an encounter without one. The dead still count: they were there at the start.
 */
export function runningRaidScale(engine: SimulationEngine, { partners = [] }: SimulationState): number | undefined {
  return raidScaleForKind(engine.getEncounterKind(), engine.getOpeningMechanicsConfig(), 1 + partners.length);
}

export interface PracticeControls {
  readonly optionsExpanded: boolean;
  readonly setOptionsExpanded: (expanded: boolean) => void;
  /** Account unlocks are configured before the fight; the in-fight panel is for the boss. */
  readonly inFightMechanicsToggles: readonly MechanicsToggleInfo[];
  readonly bossNpc: NpcSnapshot | undefined;
  readonly bossHpPresets: readonly BossHpPreset[];
  /** The running fight's ({@link runningRaidScale}). */
  readonly raidScale?: number;
  /** Practice has something to show: a toggle, or a boss to set the health of. */
  readonly hasPracticeControls: boolean;
}

export function usePracticeControls({
  engine,
  mechanicsToggles,
  simulationState,
}: {
  readonly engine?: SimulationEngine;
  readonly mechanicsToggles: readonly MechanicsToggleInfo[];
  readonly simulationState: SimulationState;
}): PracticeControls {
  const [optionsExpanded, setExpanded] = useState(() => loadSetting<boolean>('practice-options-expanded') === true);
  const setOptionsExpanded = useCallback((expanded: boolean) => {
    setExpanded(expanded);
    saveSetting('practice-options-expanded', expanded);
  }, []);
  const inFightMechanicsToggles = useMemo(
    () => mechanicsToggles.filter((toggle) => toggle.group !== 'player'),
    [mechanicsToggles],
  );
  const bossNpc = simulationState.npcs.find((npc) => npc.role === 'boss');
  const bossHpPresets = useMemo<readonly BossHpPreset[]>(
    () => (engine ? (encounterControlsForKind(engine.getEncounterKind())?.bossHpPresets ?? []) : []),
    [engine],
  );
  return {
    inFightMechanicsToggles,
    optionsExpanded,
    setOptionsExpanded,
    bossNpc,
    bossHpPresets,
    raidScale: engine && runningRaidScale(engine, simulationState),
    hasPracticeControls: mechanicsToggles.length > 0 || bossNpc !== undefined,
  };
}
