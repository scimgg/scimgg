import {
  type DrainableNpcStat,
  drainNpcStat,
  isNpcFreezeImmune,
  NPC_DRAIN_FIELDS,
  type NpcActor,
  npcStatLevel,
  releaseNpcBinding,
} from '../../../actors/NpcActor';
import type { PlayerActor } from '../../../actors/PlayerActor';
import { layBurnStack } from '../../burnStacks';
import { applyNpcPoison } from '../../npcPoison';
import type { SpecialAttackEffect } from './types';

export function applySpecialAttackEffects(
  player: PlayerActor,
  target: NpcActor,
  damage: number,
  effects: readonly SpecialAttackEffect[],
  tick: number,
): void {
  applyEffects(player, target, damage, effects, tick, 'on-hit');
}

export function applyOnFireSpecialAttackEffects(
  player: PlayerActor,
  target: NpcActor,
  effects: readonly SpecialAttackEffect[],
  tick: number,
): void {
  applyEffects(player, target, 0, effects, tick, 'on-fire');
}

/**
 * Whether an effect rides a hit that CONNECTED, rather than one that dealt damage.
 *
 * The two are not the same for a player cast. `CombatSystem` floors an accurate roll to 1 BEFORE
 * it applies `outgoingDamageMultiplier`, so an encounter that damps outgoing damage turns a landed
 * 1 into a 0 and would silently cancel these. /w/Shadow_spells and /w/Ice_spells both key off the
 * spell hitting, so they must survive that; Smoke's poison explicitly needs a DAMAGING hit, and
 * every other special-attack effect keeps its damage requirement.
 */
export function appliesOnAccurateHit(effect: SpecialAttackEffect): boolean {
  return (
    effect.effect === 'drain_attack' ||
    effect.effect === 'freeze' ||
    effect.effect === 'weaken' ||
    effect.effect === 'condemn'
  );
}

/** Whether an effect lowers the target's combat stats (a stat-drain special or spell). */
export function isStatDrainEffect(effect: SpecialAttackEffect): boolean {
  return (
    lowersDefence(effect) ||
    effect.effect === 'drain_magic_defence' ||
    effect.effect === 'drain_attack' ||
    effect.effect === 'drain_highest_offensive'
  );
}

/** Whether a stat-drain effect lowers the target's Defence (`isStatDrainEffect`). */
export function lowersDefence(effect: SpecialAttackEffect): boolean {
  return (
    effect.effect === 'drain_defence' ||
    effect.effect === 'drain_defence_by_magic' ||
    effect.effect === 'weaken' ||
    effect.effect === 'condemn' ||
    (effect.effect === 'drain_attack' && effect.alsoStrengthAndDefence === true)
  );
}

/**
 * The stats Warstrike's damage carries into after Defence, in order. The game drains Prayer between
 * Strength and Attack; NPCs here have no Prayer level, so it takes nothing.
 */
const WARSTRIKE_OVERFLOW: readonly DrainableNpcStat[] = ['strength', 'attack', 'magic', 'ranged'];

/**
 * Only `bind` reads this, and only to decide whether freeze immunity applies to it.
 *
 * OSRS runs binds and freezes off one immunity, so a Zamorak godsword landing on a frozen target
 * must be refused exactly as a second Ice spell would be. Scorching shackles are exempt: they are
 * SCHEDULED at launch with their own refresh policy (see {@link SpecialAttackDef.onFireEffects}),
 * and subjecting a reservation to a window that has not started yet would reject binds the capture
 * says land.
 */
type EffectTiming = 'on-hit' | 'on-fire';

function applyEffects(
  player: PlayerActor,
  target: NpcActor,
  damage: number,
  effects: readonly SpecialAttackEffect[],
  tick: number,
  timing: EffectTiming,
): void {
  if (!target.debuffs) target.debuffs = {};

  for (const effect of effects) {
    switch (effect.effect) {
      case 'weaken': {
        // /w/Emberlight#Special_attack: additive drains from BASE levels, even on an accurate zero.
        const percent = target.formulaStats?.attributes?.includes('demon') ? 15 : 5;
        for (const stat of ['attack', 'strength', 'defence'] as const) {
          drainNpcStat(target, stat, Math.floor((maximumStatLevel(target, stat) * percent) / 100) + 1);
        }
        break;
      }
      case 'condemn': {
        // /w/Accursed_sceptre#Special_attack: 15% off the maximum level, never below 85% of it, so it
        // neither stacks nor undoes a stronger drain. The 85% is what floors: Yama's 225 goes to 191.
        // A contract's raised levels start above the maximum read here, and so take a second drain.
        for (const stat of ['defence', 'magic'] as const) {
          const maximum = maximumStatLevel(target, stat);
          const lowest = Math.floor((maximum * 85) / 100);
          drainNpcStat(target, stat, Math.min(maximum - lowest, npcStatLevel(target, stat) - lowest));
        }
        break;
      }
      case 'drain_defence': {
        if (effect.onlyFromBaseLevel === true && (target.debuffs.defenceDrain ?? 0) > 0) break;
        if (effect.flat) {
          let left = damage - drainNpcStat(target, 'defence', damage);
          if (effect.overflows !== true || npcStatLevel(target, 'defence') > 0) break;
          for (const stat of WARSTRIKE_OVERFLOW) {
            left -= drainNpcStat(target, stat, left);
            if (npcStatLevel(target, stat) > 0) break;
          }
        } else if (effect.percent) {
          drainNpcStat(target, 'defence', percentOfCurrentLevel(target, 'defence', effect.percent));
        }
        break;
      }
      case 'drain_defence_by_magic': {
        // The planner's `defenceDrainBetweenHits` assumes this exact amount for a later hit's roll.
        const { numerator, denominator } = effect.targetMagicLevelRatio;
        drainNpcStat(target, 'defence', Math.floor((npcStatLevel(target, 'magic') * numerator) / denominator));
        break;
      }
      case 'drain_magic_defence': {
        target.debuffs.magicDefenceDrain = (target.debuffs.magicDefenceDrain ?? 0) + damage;
        break;
      }
      case 'drain_attack': {
        // /w/Shadow_spells: refused outright once the stat is already down rather than stacking toward
        // zero. Each stat is judged alone — a drain on another one must not block it.
        const stats: readonly DrainableNpcStat[] =
          effect.alsoStrengthAndDefence === true ? ['attack', 'strength', 'defence'] : ['attack'];
        for (const stat of stats) {
          if (target.debuffs[NPC_DRAIN_FIELDS[stat]]) continue;
          drainNpcStat(target, stat, percentOfCurrentLevel(target, stat, effect.percent));
        }
        break;
      }
      case 'drain_highest_offensive': {
        drainHighestOffensiveStat(target, effect.percent);
        break;
      }
      case 'poison': {
        applyNpcPoison({ target, sourceId: player.id, severity: effect.severity, tick });
        break;
      }
      case 'freeze': {
        // `tick` is the attack's LAUNCH tick (`CombatSystem.applyFreezeAtLaunch`, or an on-fire
        // effect). The target holds for `durationTicks` ticks starting the tick after: Burst targets
        // first move again at cast + 17, Barrage at cast + 33 (cast + 36 with a sceptre's 35) in
        // inferno-waves-1-68 and the ToB captures.
        // Covers both halves of /w/Ice_spells' rule, judged on the launch tick: a live freeze cannot
        // be refreshed, and the target stays immune for five ticks after one ends (captured casts on
        // the thaw tick and the tick after it freeze nothing: inferno-waves-1-68 t5661, t6422).
        if (isNpcFreezeImmune(target, tick)) break;
        const resistance = target.formulaStats?.freezeResistance ?? 0;
        const durationTicks = Math.floor((effect.durationTicks * Math.max(0, 100 - resistance)) / 100);
        if (durationTicks <= 0) break;
        target.debuffs.boundFromTick = tick + 1;
        target.debuffs.boundUntilTick = tick + 1 + durationTicks;
        break;
      }
      case 'bind': {
        // A bind landing ON a hit is a freeze and answers to the shared immunity, or a Zamorak
        // godsword could refresh a live Ice freeze by extending its window, and re-bind during the
        // five ticks an Ice thaw is supposed to protect.
        if (timing === 'on-hit' && isNpcFreezeImmune(target, tick)) break;
        const from = tick + (effect.delayTicks ?? 0);
        const until = from + effect.durationTicks;
        const existingFrom = target.debuffs.boundFromTick;
        const existingUntil = target.debuffs.boundUntilTick;
        const overlaps = existingUntil !== undefined && (existingFrom ?? 0) <= until && from <= existingUntil;
        target.debuffs.boundFromTick = overlaps ? Math.min(existingFrom ?? 0, from) : from;
        target.debuffs.boundUntilTick = overlaps ? Math.max(existingUntil, until) : until;
        break;
      }
      case 'release_binding': {
        // Only a bind that is really on the target ends: since 3 December 2025 Break Shackles unfreezes
        // only legitimately frozen or bound NPCs (/w/Blue_Moon_spear § Changes), not any boss that
        // happens to stand still.
        releaseNpcBinding(target, tick);
        break;
      }
      case 'burn': {
        layBurnStack({
          target,
          sourceId: player.id,
          origin: 'special-attack',
          severity: effect.severity,
          pulses: effect.pulses,
          tick,
          firstPulseDelayTicks: effect.firstPulseDelayTicks,
          ...(effect.lifetimeTicks === undefined ? {} : { lifetimeTicks: effect.lifetimeTicks }),
        });
        break;
      }
      default:
        assertNever(effect);
    }
  }
}

/**
 * "If all stats are equal, it will drain both Attack and Strength, then Ranged, then Magic in that
 * order" (/w/Dinh's_bulwark, rev 15445034): the highest current level loses the percentage, a tie going
 * to the earlier stat, except that Attack and Strength tied for highest are both drained.
 */
function drainHighestOffensiveStat(target: NpcActor, percent: number): void {
  if (target.formulaStats === undefined) return;
  const stats = ['attack', 'strength', 'ranged', 'magic'] as const;
  const levels = stats.map((stat) => npcStatLevel(target, stat));
  const highest = Math.max(...levels);
  const tiedMelee = levels[0] === highest && levels[1] === highest;
  for (const stat of tiedMelee ? (['attack', 'strength'] as const) : [stats[levels.indexOf(highest)]]) {
    drainNpcStat(target, stat, percentOfCurrentLevel(target, stat, percent));
  }
}

/** The level a drain sized from the target's maximum stat reads (`NpcActor.drainReferenceLevels`). */
function maximumStatLevel(target: NpcActor, stat: DrainableNpcStat): number {
  return (target.drainReferenceLevels ?? target.formulaStats?.levels)?.[stat] ?? 1;
}

function percentOfCurrentLevel(target: NpcActor, stat: DrainableNpcStat, percent: number): number {
  return Math.floor((npcStatLevel(target, stat) * percent) / 100);
}

function assertNever(value: never): never {
  throw new Error(`Unhandled special attack effect: ${JSON.stringify(value)}`);
}
