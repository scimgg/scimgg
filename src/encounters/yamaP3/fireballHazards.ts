import type { ActorId } from '../../core/actors/types';
import type { EncounterContext, EnvironmentalDamage } from '../../core/encounters/types';
import { eventOwner } from '../../core/players/playerIds';
import type { Coordinate } from '../../types/simulation';
import { log } from '../../util/Logger';
import {
  type FireballPhaseInfo,
  fireballSetOutcome,
  getFireballFallProgress,
  shadowWaveImmunityTickAfter,
} from './fireball';
import type { YamaPlayer } from './players';
import { publishedCrashId, type YamaPlayerCrashes } from './state';

export type FireballHazardContext = Pick<EncounterContext, 'tick' | 'tickEvents' | 'grantNextAttackSpeedup'>;

type FireballHazardInput = {
  readonly ctx: FireballHazardContext;
  /** Whom the sets are aimed at. */
  readonly ownerId: ActorId;
  /** The owner, or null once they are dead: their sets still land, on no one. */
  readonly player: YamaPlayer | null;
  /** The owner's own sets, on their side's lines. */
  readonly activePhases: readonly FireballPhaseInfo[];
  readonly sourceActorId: string;
  readonly damage: EnvironmentalDamage['baseDamage'];
  /** The hazards landing now, to anyone. */
  readonly damages: EnvironmentalDamage[];
  /** The shadow-wave hits this tick still has to come, which can rule out a dodge as `damages` can. */
  readonly waveHitsDue: readonly EnvironmentalDamage[];
};

/**
 * One player's own Shadow Crash against that player: no one else is hit by it, or can dodge it for a reward.
 * The first is observed and the second inferred (`docs/encounters/yama-facts-spec.md` §6).
 */
export function resolveFireballHazards(crashes: YamaPlayerCrashes, input: FireballHazardInput): void {
  const { ctx, player, ownerId, damages, waveHitsDue } = input;
  for (const activePhase of input.activePhases) {
    const { instanceId } = activePhase;
    const centerPosition = crashes.startPositions.get(instanceId);
    if (!centerPosition) continue;
    const { phase } = getFireballFallProgress(activePhase.startTick, ctx.tick);
    if (phase === 'impact' && !crashes.impactEmitted.has(instanceId)) {
      crashes.impactEmitted.add(instanceId);
      ctx.tickEvents.emit({
        type: 'fireball_impact',
        sourceId: input.sourceActorId,
        targetPosition: centerPosition,
        fireballIndex: publishedCrashId(crashes, instanceId),
        ...eventOwner(ownerId),
      });
    }
    if (player === null) continue;
    const { position } = player;
    const outcome = fireballSetOutcome(
      { center: centerPosition, angle: activePhase.angle, startTick: activePhase.startTick },
      ctx.tick,
      position,
    );
    if (outcome === null) continue;
    if (outcome !== 'perfect-dodge') {
      const dealt = outcome === 'impact' ? crashes.impactDealt : crashes.explosionDealt;
      if (dealt.has(instanceId)) continue;
      dealt.add(instanceId);
      damages.push({
        baseDamage: input.damage,
        attackType: 'typeless',
        source: 'Fireball',
        targetId: ownerId,
        playerPosition: [...position] as Coordinate,
      });
      continue;
    }
    if (crashes.explosionDealt.has(instanceId) || crashes.perfectDodgeTriggered.has(instanceId)) continue;
    if (player.actor.combatTimers.markOfDarknessActiveTicks <= 0) continue;
    const pendingMinimumDamage = [...waveHitsDue, ...damages]
      .filter(({ targetId }) => targetId === ownerId)
      .reduce((sum, { baseDamage }) => sum + (typeof baseDamage === 'number' ? baseDamage : baseDamage[0]), 0);
    if (player.actor.vitals.hp <= pendingMinimumDamage) continue;
    crashes.perfectDodgeTriggered.add(instanceId);
    crashes.shadowWaveImmunityTick = shadowWaveImmunityTickAfter(ctx.tick);
    ctx.grantNextAttackSpeedup(ownerId, 1);
    ctx.tickEvents.emit({
      type: 'yama_perfect_dodge',
      fireballIndex: publishedCrashId(crashes, instanceId),
      playerPosition: [...position] as Coordinate,
      fireballCenter: [...centerPosition] as Coordinate,
      angle: activePhase.angle,
      ...eventOwner(ownerId),
    });
    log.info(
      'PerfectDodge',
      `🛡️ tick ${ctx.tick}: ${ownerId} at [${position[0]}, ${position[1]}] dodged fireball ` +
        `#${instanceId} centered [${centerPosition[0]}, ${centerPosition[1]}] (${activePhase.angle}) ` +
        `with Mark of Darkness — granting +1 tick to the next attack.`,
    );
  }
}
