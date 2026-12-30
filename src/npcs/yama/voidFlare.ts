import type { NpcActor } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { markNpcDead } from '../../core/npcDeath';
import type { NpcDefinitionContext } from '../../core/npcs';
import { createNpcDefinition } from '../../core/npcs';
import { PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import { fmix32 } from '../../core/rng';
import { getMonsterFormulaStats, getMonsterHp } from '../../data/monsterData';
import type { Coordinate, TickNumber } from '../../types/simulation';
import {
  VOID_FLARE_DETONATED_DEATH_CAUSE,
  VOID_FLARE_FUSE_BAR_LEAD_TICKS,
  VOID_FLARE_NPC_ID,
  VOID_FLARE_UNTARGETABLE_TICKS,
  voidFlareHash,
} from './timing';

export { VOID_FLARE_NPC_ID } from './timing';

export type VoidFlareExplosionDamage =
  | 'lethal'
  | { readonly atZeroHp: [number, number]; readonly perRemainingHp: number };

/** One player's hit from an explosion. */
export type VoidFlareImpact = {
  readonly impactTick: number;
  readonly targetId: ActorId;
  readonly damage: number;
};

export type VoidFlareState = {
  readonly damageRollIndex: number;
  readonly explodeTick: number;
  readonly variant: 'fire' | 'shadow';
  lifecycle: 'charging' | 'detonated' | 'destroyed';
};

export type VoidFlareDefinitionConfig = {
  readonly damageSeed: number;
  readonly explosionDamage: VoidFlareExplosionDamage;
  readonly getBoss: (context: NpcDefinitionContext) => NpcActor | null | undefined;
  readonly scheduleImpact: (impact: VoidFlareImpact) => void;
  /** Which of an explosion's hits Yama heals by ({@link voidFlareExplosionHeal}). */
  readonly healsBy: (hits: readonly VoidFlareImpact[]) => VoidFlareImpact;
};

export type CreateVoidFlareActorInput = {
  readonly id: string;
  readonly damageRollIndex: number;
  readonly position: Coordinate;
  readonly spawnTick: TickNumber;
  readonly chargeTicks: number;
  readonly currentHp?: number;
  readonly guaranteedPlayerMaximum?: boolean;
};

// Captures place the player splat one tick after the detonation heal and explosion event.
const VOID_FLARE_IMPACT_DELAY_TICKS = 1;

export const voidFlareDefinition = createNpcDefinition<VoidFlareState, VoidFlareDefinitionConfig>({
  id: 'yama-void-flare',
  // A flare the player kills dies as a queued NPC. Its fuse stays its own: detonation and
  // `destroyVoidFlare` are scripted deaths at the HP it has left, and a flare at 0 HP never detonates.
  deathPolicy: 'queued',
  spawnUntargetableTicks: VOID_FLARE_UNTARGETABLE_TICKS,
  move: false,
  onDefeated: ({ actor, defeat }) => {
    actor.despawnTick = defeat.tick;
  },
  resolveLocalEffects: ({ actor, config, context }) => {
    if (actor.state.lifecycle !== 'charging') return [];
    if (!actor.alive) {
      actor.state.lifecycle = 'destroyed';
      context.tickEvents.emit({
        type: 'voidflare_destroyed',
        flareId: actor.id,
        position: actor.position,
        variant: actor.state.variant,
      });
      return [];
    }
    if (context.tick < actor.state.explodeTick) return [];

    markNpcDead(actor, context.tick);
    actor.deathCause = VOID_FLARE_DETONATED_DEATH_CAUSE;
    actor.state.lifecycle = 'detonated';
    // By the hitpoints it has left, never those it spawned with.
    const [minimumDamage, maximumDamage] =
      config.explosionDamage === 'lethal'
        ? [999, 999]
        : voidFlareExplosionBand(config.explosionDamage, actor.vitals.hp);
    const spread = maximumDamage - minimumDamage + 1;
    const impactTick = context.tick + VOID_FLARE_IMPACT_DELAY_TICKS;
    let roll = voidFlareHash(config.damageSeed, context.tick * 100 + actor.state.damageRollIndex);
    // Everyone alive is hit, each for a roll of their own.
    const hits = context.world.getPlayers().flatMap((player): VoidFlareImpact[] => {
      if (!player.alive) return [];
      const damage = minimumDamage + (roll % spread);
      roll = fmix32(roll);
      return [{ impactTick, targetId: player.id, damage }];
    });
    for (const hit of hits) config.scheduleImpact(hit);

    const boss = config.getBoss(context);
    // Lethal-contract explosions account for no heal splats in the captures.
    const heal =
      config.explosionDamage === 'lethal'
        ? 0
        : applyNpcHealing(boss, voidFlareExplosionHeal(config.healsBy(hits).damage, hits.length), context.tickEvents);
    context.tickEvents.emit({
      type: 'voidflare_exploded',
      flareId: actor.id,
      position: actor.position,
      variant: actor.state.variant,
      damage: hits.find(({ targetId }) => targetId === PLAYER_ACTOR_ID)?.damage,
      heal,
    });
    return [];
  },
});

export function createVoidFlareActor(input: CreateVoidFlareActorInput) {
  const currentHp = input.currentHp ?? 71;
  const maxHp = getMonsterHp(VOID_FLARE_NPC_ID) ?? currentHp;
  const formulaStats = getMonsterFormulaStats(VOID_FLARE_NPC_ID);
  if (formulaStats === undefined) throw new TypeError(`Missing monster formula stats for NPC ${VOID_FLARE_NPC_ID}`);
  const actor: NpcActor = {
    id: input.id,
    kind: 'npc',
    role: 'minion',
    alive: true,
    position: input.position,
    previousPosition: input.position,
    facing: 0,
    size: 2,
    vitals: { hp: currentHp, maxHp },
    npcTypeId: VOID_FLARE_NPC_ID,
    archetypeId: 'voidflare',
    history: new Map<TickNumber, Coordinate>(),
    spawnTick: input.spawnTick,
    despawnTick: input.spawnTick + input.chargeTicks,
    despawnTimerLeadTicks: VOID_FLARE_FUSE_BAR_LEAD_TICKS,
    // The server keeps the flare's `headbar id=2` up from activation, hit or not.
    alwaysShowHealthBar: true,
    combat: {
      attackSpeed: 0,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: 12133, walk: null, run: null, attack: null, death: 12134 },
    },
    formulaStats: {
      ...formulaStats,
      alwaysMaximumPlayerHit: input.guaranteedPlayerMaximum ?? true,
      alwaysAccuratePlayerHit: true,
      demonbaneVulnerability: 2,
    },
  };
  return voidFlareDefinition.createActor(actor, {
    damageRollIndex: input.damageRollIndex,
    explodeTick: input.spawnTick + input.chargeTicks,
    variant: 'shadow',
    lifecycle: 'charging',
  });
}

export function destroyVoidFlare(actor: NpcActor, context: Pick<NpcDefinitionContext, 'tick' | 'tickEvents'>): void {
  const state = voidFlareDefinition.getState(actor);
  if (!state || !actor.alive || state.lifecycle !== 'charging') return;
  markNpcDead(actor, context.tick);
  actor.despawnTick = context.tick;
  state.lifecycle = 'destroyed';
  context.tickEvents.emit({
    type: 'voidflare_destroyed',
    flareId: actor.id,
    position: actor.position,
    variant: state.variant,
  });
}

/** What an explosion that hit `playersHit` heals Yama for, by one player's `damage`: 8/3 of it for one, 4/3 for two. */
export function voidFlareExplosionHeal(damage: number, playersHit: number): number {
  return Math.floor((damage * 8) / (3 * playersHit));
}

export function voidFlareExplosionBand(
  spec: Exclude<VoidFlareExplosionDamage, 'lethal'>,
  remainingHp: number,
): [number, number] {
  const scaled = Math.floor(Math.max(0, remainingHp) * spec.perRemainingHp);
  return [spec.atZeroHp[0] + scaled, spec.atZeroHp[1] + scaled];
}
