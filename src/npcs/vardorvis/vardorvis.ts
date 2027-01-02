import type { NpcActor } from '../../core/actors/NpcActor';
import type { PrayerReduction } from '../../core/combat/CombatSystem';
import { isNpcActionReady, scheduleNpcAction } from '../../core/combat/npcActionClock';
import {
  type AttackPlan,
  canNpcAttack,
  hasNpcAttackReach,
  resolveAttackRequest,
} from '../../core/combat/npcAttackRequest';
import { applyNpcHealing } from '../../core/combat/npcHealing';
import { contextAttackDecisions } from '../../core/decisionRandom';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import type { TickEvents } from '../../core/events/TickEvents';
import { isNpcMovementSuppressed } from '../../core/npcCombatMovement';
import { canNpcActThisTurn } from '../../core/npcDeath';
import { isArenaFootprintWalkable } from '../../core/npcMovementCollision';
import { createNpcStepOccupancyPredicate } from '../../core/npcOccupancy';
import { isPlayerUnderFootprint, type NpcPursuitProfile, pursuePlayer } from '../../core/npcPursuit';
import { findNpcMeleeRoute } from '../../core/npcRouteFinding';
import { createNpcDefinition, NpcDefinitionCollection } from '../../core/npcs';
import type { NpcDefinitionContext } from '../../core/npcs/types';
import type { WorldState } from '../../core/WorldState';
import { getMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';

// NPC type 12223, size 2: cache 2772 (build 242) and RuneLite gameval NpcID VARDORVIS (commit ba34df51158d41e86365be1250ae018e62b96d14), see docs/encounters/vardorvis-facts-spec.md. Both Awakened recordings spawn the boss as 12223 with size 2, so one type serves every mode.
export const VARDORVIS_NPC_ID = 12223;
export const VARDORVIS_SIZE = 2;
// He spawns facing north-west: orientation 768 on NPC 12426 in both Awakened recordings, and `spawnangle=north-west` in the normal-mode packet logs.
export const VARDORVIS_SPAWN_FACING = 768;
// https://oldschool.runescape.wiki/w/Vardorvis#Awakened
export const VARDORVIS_AWAKENED_MAX_HP = 1400;
export const VARDORVIS_ID = 'vardorvis';

// Melee swings (seq 10340) are 5 ticks apart: 22 of 32 gaps in the Awakened attempt
// 20261128-190810-region-4405.jsonl, the longer gaps all spanning a dash or Strangle.
export const VARDORVIS_ATTACK_SPEED = 5;
// Vardorvis is not aggressive until attacked (https://oldschool.runescape.wiki/w/Vardorvis). In both recorded attempts his first swing (seq 10340) comes one tick after the first hitsplat on him: A1 tick 21 after the hit at 20 and A2 tick 14 after the hit at 13, although the delays from the rise are 21 and 14. See docs/encounters/vardorvis-policy.md#first-swing-delay.
export const VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS = 1;
// He runs his chase: up to 2 tiles a tick, stopping on the step that reaches. Recorded boss tiles are the north-east corner of his 2x2 (south-west = recorded - 1). Outside the ticks around a dash, against the player's tile on the tick before, both moves that needed 2+ steps to reach took 2 tiles (A1 23, A2 16), and 47 of the 49 that needed one step or none (or escaped an overlap) took 1. See docs/encounters/vardorvis-policy.md#chase-speed.
export const VARDORVIS_CHASE_STEPS_PER_TICK = 2;

/**
 * He chases "with routefinding" (https://oldschool.runescape.wiki/w/Vardorvis/Strategies?oldid=15404623, Fight overview), so he paths around the pillars rather than stopping behind them: the breadth-first melee route Sol Heredit uses, at run speed. With the player under him he steps one cardinal tile out, as all 19 recorded under-him moves did (docs/encounters/vardorvis-policy.md#chase-speed). With no route he holds here; on his attack slot the encounter darts to the player or cracks the floor under them instead (docs/encounters/vardorvis-policy.md#unreachable-player).
 */
function vardorvisPursuitProfile(actor: NpcActor, context: Pick<NpcDefinitionContext, 'world'>): NpcPursuitProfile {
  const canEnterActors = createNpcStepOccupancyPredicate(context.world.occupancy);
  return {
    size: actor.size,
    maxSpeed: VARDORVIS_CHASE_STEPS_PER_TICK,
    canOccupy: isArenaFootprintWalkable,
    canStep: (current, candidate, size) => actor.passThruNpcs === true || canEnterActors(current, candidate, size),
    underFootprint: 'random-cardinal',
    unreachable: 'hold',
  };
}

// Wiki infobox (Awakened): Strength 391-522 and Defence 268-181, "scales linearly with remaining HP". Full health gives the first value of each range and zero health the second.
const STRENGTH_AT_FULL_HP = 391;
const STRENGTH_AT_ZERO_HP = 522;
const DEFENCE_AT_FULL_HP = 268;
const DEFENCE_AT_ZERO_HP = 181;

const MELEE_PLAN = {
  // https://oldschool.runescape.wiki/w/Vardorvis (slash melee).
  formulaStyle: 'melee_slash',
  damageType: 'melee',
  attackKind: 'melee_slash',
  // His hit resolves on the swing tick: every recorded melee hitsplat shows one tick after its swing (`VARDORVIS_MELEE_SWINGS`, `VARDORVIS_PLAYER_HITS`), the client's tick after the server's.
  impactDelayTicks: 0,
  sourceDeathPolicy: 'cancel-before-impact',
} as const satisfies AttackPlan;
// Protect from Melee lets 10% of a hit through, floored (docs/encounters/vardorvis-policy.md#melee-through-protect-from-melee). Fitted to the 81 recorded protected melee hits, 0 to 5 against his 46 to 55 max hits; both recorded 5s came below 650 health. The Wiki's "roughly 75%" reduction would allow up to 11 to 15, which neither attempt shows (open question 21).
export const VARDORVIS_MELEE_PRAYER_PENETRATION = 0.1;
const MELEE_PRAYER_REDUCTION = {
  type: 'reduce',
  value: VARDORVIS_MELEE_PRAYER_PENETRATION,
} as const satisfies PrayerReduction;

export interface VardorvisState {
  /** Null until he first takes damage, then the tick of his first swing. */
  firstActionTick: number | null;
  /** He does not swing before this tick: set while a head projectile flies (`holdVardorvisMelee`). */
  meleeHeldUntilTick: number;
  /** What his next swing plays in place of his melee clip, and the ticks to the swing after it; that swing consumes it (`setVardorvisNextSwing`). */
  nextSwing: { readonly clipId: string; readonly nextAfterTicks: number } | null;
  /** Before this tick he stays on his tile and his swings play no clip: his Strangle pose stands in (`poseVardorvisUntil`). */
  posedUntilTick: number;
}

/** Defence rounds down, by the wiki's DPS calculator alone (compared as a black box, 1 January 2027). Strength's rounding is unsourced. */
export function scaledVardorvisLevels(hp: number): { strength: number; defence: number } {
  const lost = VARDORVIS_AWAKENED_MAX_HP - Math.min(Math.max(hp, 0), VARDORVIS_AWAKENED_MAX_HP);
  const fraction = lost / VARDORVIS_AWAKENED_MAX_HP;
  return {
    strength: Math.round(STRENGTH_AT_FULL_HP + (STRENGTH_AT_ZERO_HP - STRENGTH_AT_FULL_HP) * fraction),
    defence: Math.floor(DEFENCE_AT_FULL_HP + (DEFENCE_AT_ZERO_HP - DEFENCE_AT_FULL_HP) * fraction),
  };
}

export function applyVardorvisScaling(actor: NpcActor): void {
  if (!actor.formulaStats) return;
  const { strength, defence } = scaledVardorvisLevels(actor.vitals.hp);
  actor.formulaStats.levels.strength = strength;
  actor.formulaStats.levels.defence = defence;
}

/** Wiki: Vardorvis heals for 50% of the damage he inflicts, rounded down. Through the shared heal owner, so the heal splat shows and a dying Vardorvis is not healed. Returns the amount healed. */
export function healVardorvis(actor: NpcActor, damageDealt: number, events: TickEvents): number {
  if (actor.vitals.hp <= 0) return 0;
  const healed = applyNpcHealing(actor, Math.floor(damageDealt / 2), events);
  if (healed > 0) applyVardorvisScaling(actor);
  return healed;
}

function isAttackSlot(actor: NpcActor, state: VardorvisState, tick: number): boolean {
  return (
    canNpcActThisTurn(actor, tick) &&
    state.firstActionTick !== null &&
    tick >= state.firstActionTick &&
    tick >= state.meleeHeldUntilTick &&
    isNpcActionReady(actor.combat, tick)
  );
}

const definition = createNpcDefinition<VardorvisState, undefined>({
  id: VARDORVIS_ID,
  onDamageResolved: ({ actor, context }) => {
    applyVardorvisScaling(actor);
    wakeVardorvis(actor, context.tick);
  },
  move: ({ actor, context }) => {
    if (actor.state.firstActionTick === null || !canNpcActThisTurn(actor, context.tick)) return [];
    if (context.tick < actor.state.posedUntilTick) return [];
    const target = actor.combat.targetId === null ? undefined : context.world.actors.get(actor.combat.targetId);
    if (!target?.alive || isNpcMovementSuppressed(actor, context.world.getPlayer(), context.tick)) return [];
    if (
      !isPlayerUnderFootprint(actor.position, actor.size, target.position) &&
      hasNpcAttackReach(actor, target, actor.combat.attackRange)
    )
      return [];
    return pursuePlayer(actor, target.position, context.random, vardorvisPursuitProfile(actor, context));
  },
  tick: ({ actor, context }) => {
    const empty = { environmentalDamages: [] };
    if (!isAttackSlot(actor, actor.state, context.tick)) return empty;
    const target = context.world.getPlayer();
    if (!target?.alive || !canNpcAttack(actor, target, MELEE_PLAN)) return empty;
    const attack = resolveAttackRequest({
      attacker: actor,
      target,
      plan: MELEE_PLAN,
      random: context.random,
      labelled: contextAttackDecisions(context),
    });
    if (!attack) throw new TypeError('Missing formula stats for Vardorvis or the player');
    const swing = actor.state.nextSwing;
    actor.state.nextSwing = null;
    if (context.tick >= actor.state.posedUntilTick) {
      emitEncounterVisual(context.tickEvents, {
        animations: [{ actorId: actor.id, clipId: swing?.clipId ?? 'attack', delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      });
    }
    actor.combat.lastAttackTick = context.tick;
    scheduleNpcAction(actor.combat, context.tick, swing?.nextAfterTicks ?? VARDORVIS_ATTACK_SPEED);
    return { environmentalDamages: [], npcAttacks: [{ ...attack, prayerReduction: MELEE_PRAYER_REDUCTION }] };
  },
});

export const vardorvisDefinitions = new NpcDefinitionCollection([definition.register(undefined)]);
export const getVardorvisState = definition.getState;

/** His attack timer is up this tick and nothing holds it: he has woken, no head flies, and he may act. A swing, a dash or a reach for an unreachable player takes the slot. */
export function isVardorvisAttackSlot(actor: NpcActor, tick: number): boolean {
  const state = definition.getState(actor);
  return state !== null && isAttackSlot(actor, state, tick);
}

/** His Strangle pose holds him on his tile this tick (`poseVardorvisUntil`). */
export function isVardorvisPosed(actor: NpcActor, tick: number): boolean {
  const state = definition.getState(actor);
  return state !== null && tick < state.posedUntilTick;
}

/** The player is in his melee reach from where he stands. */
export function isVardorvisInReach(actor: NpcActor, target: Parameters<typeof canNpcAttack>[1]): boolean {
  return canNpcAttack(actor, target, MELEE_PLAN);
}

/** Out of his reach with no melee route to them, by the same route search his chase uses: for example outside the Tendril wall. */
export function isVardorvisUnreachable(
  actor: NpcActor,
  target: Parameters<typeof canNpcAttack>[1],
  world: Readonly<WorldState>,
): boolean {
  if (isPlayerUnderFootprint(actor.position, actor.size, target.position) || isVardorvisInReach(actor, target)) {
    return false;
  }
  const profile = vardorvisPursuitProfile(actor, { world });
  const route = findNpcMeleeRoute({
    source: actor.position,
    size: actor.size,
    destination: target.position,
    canOccupy: profile.canOccupy,
    canStep: profile.canStep,
    moveNear: false,
  });
  return route.kind === 'failed';
}

/** Starts his fight on `tick`, as his first hit does: his first swing comes `VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS` later. Does nothing once he is awake. */
export function wakeVardorvis(actor: NpcActor, tick: number): void {
  const state = definition.getState(actor);
  if (state) state.firstActionTick ??= tick + VARDORVIS_FIRST_SWING_AFTER_HIT_TICKS;
}

/** Keeps him from swinging before `untilTick`; never shortens a hold already set. */
export function holdVardorvisMelee(actor: NpcActor, untilTick: number): void {
  const state = definition.getState(actor);
  if (state) state.meleeHeldUntilTick = Math.max(state.meleeHeldUntilTick, untilTick);
}

/** Makes his next swing play `clipId` instead of his melee clip, with the swing after it `nextAfterTicks` later; null clears it. */
export function setVardorvisNextSwing(actor: NpcActor, swing: VardorvisState['nextSwing']): void {
  const state = definition.getState(actor);
  if (state) state.nextSwing = swing;
}

/** Keeps him on his tile, swinging with no clip, until `untilTick`; a later call replaces it, so it can end early. */
export function poseVardorvisUntil(actor: NpcActor, untilTick: number): void {
  const state = definition.getState(actor);
  if (state) state.posedUntilTick = untilTick;
}

/** Vardorvis at `hp` (full health by default) of his Awakened maximum, his levels scaled to it. */
export function createVardorvis(
  position: Coordinate,
  targetId: string | null,
  hp: number = VARDORVIS_AWAKENED_MAX_HP,
): NpcActor {
  const formulaStats = getMonsterFormulaStats(VARDORVIS_NPC_ID, { hitpoints: VARDORVIS_AWAKENED_MAX_HP });
  if (!formulaStats) throw new TypeError('Missing Awakened Vardorvis formula stats');
  const actor = definition.createActor(
    {
      id: VARDORVIS_ID,
      kind: 'npc',
      role: 'boss',
      npcTypeId: VARDORVIS_NPC_ID,
      archetypeId: VARDORVIS_ID,
      position: [...position],
      previousPosition: [...position],
      size: VARDORVIS_SIZE,
      facing: VARDORVIS_SPAWN_FACING,
      alive: true,
      history: new Map(),
      vitals: { hp, maxHp: VARDORVIS_AWAKENED_MAX_HP },
      // The Slayer helmet's bonus excludes the Awakened variants even on a Vardorvis task
      // (/w/Slayer_helmet, rev 15389555).
      formulaStats: { ...formulaStats, slayerTaskEligible: false },
      combat: {
        attackSpeed: VARDORVIS_ATTACK_SPEED,
        attackRange: 1,
        attackStyle: 'melee',
        targetId,
        nextActionTick: 0,
        lastAttackTick: null,
        animations: { idle: null, walk: null, run: null, attack: null, death: null },
      },
    },
    { firstActionTick: null, meleeHeldUntilTick: 0, nextSwing: null, posedUntilTick: 0 },
  );
  applyVardorvisScaling(actor);
  return actor;
}
