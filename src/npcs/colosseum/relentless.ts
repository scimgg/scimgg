import type { PlayerActor } from '../../core/actors/PlayerActor';
import type { AttackPlan } from '../../core/combat/npcAttackRequest';
import { type ColosseumRelentlessRank, RELENTLESS_DEFENCE_BYPASS_PERCENT, RELENTLESS_MAX_HIT_BONUS } from './constants';

/**
 * Relentless (Wiki /w/Fortis_Colosseum/Modifiers) for one attack: the defence roll is made against the
 * player's Defence level lowered by the bypassed share, rounded down (MODEL; the current, boosted
 * level is used), the max hit rises, and rank III skips the accuracy roll (Wiki; UNVERIFIED per NPC
 * type). Rank 0 returns `player` and `plan` themselves.
 */
export function applyRelentless(
  player: PlayerActor,
  plan: AttackPlan & { readonly maxHit: number },
  rank: ColosseumRelentlessRank,
): { readonly target: PlayerActor; readonly plan: AttackPlan } {
  if (rank === 0) return { target: player, plan };
  const defence = player.stats.defence;
  const bypassed = Math.floor((defence.current * RELENTLESS_DEFENCE_BYPASS_PERCENT[rank]) / 100);
  return {
    target: { ...player, stats: { ...player.stats, defence: { ...defence, current: defence.current - bypassed } } },
    plan: {
      ...plan,
      maxHit: plan.maxHit + RELENTLESS_MAX_HIT_BONUS[rank],
      ...(rank === 3 ? { alwaysHits: true } : {}),
    },
  };
}
