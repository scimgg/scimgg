import type { NpcActor } from '../../core/actors/NpcActor';
import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import type { EncounterContext, EncounterTickResult, NpcMovementRequest } from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { markNpcDead } from '../../core/npcDeath';
import { findNpcMeleeRoute, findNpcTileRoute } from '../../core/npcRouteFinding';
import { createNpcDefinition, type DefinedNpcActor } from '../../core/npcs';
import type { Coordinate } from '../../types/simulation';
import { beginAddExit, createVerzikNpc, footprintDistance, stepToTile, VERZIK_NYLOCAS_STATS } from './actors';

/**
 * Verzik's combat Nylocas (Ischyros, Toxobolos, Hagios): they chase the player, light a fuse on
 * contact or explode on a timeout, and leave three ticks after the blast. One killed first dies
 * instead, and leaves two ticks into its death clip. When to summon one, which variant, and what
 * happens to survivors at a phase boundary stay with the encounter.
 */

// 57 of 59 captured adds take their first step at +3. H:t406–410 has two at +4.
const APPROACH_DELAY = 3;
// S8:t291–299 and S10:t502–512 show contact before age +5 failing to start the fuse.
const FUSE_READY_AGE = 5;
// S8:t475 steps diagonally adjacent and keeps chasing until cardinal contact at t479.
// Without contact one lights its fuse at age 24 and explodes at 26. On Blert.io all 35 Normal Mode adds
// removed at age 29–30 leave 26 ticks after their first step (here at +3); 29 had no contact on their
// final step, and 15 of those moved 22 steps with no recorded attack on them. Blert records no
// explosion sequence, so the blast tick is inferred from the packet-backed three-tick removal delay.
// The Wiki's Verzik Vitur article describes an explosion when the timer runs out.
const FUSE_TICKS = 2;
const TIMEOUT_FUSE_AGE = 24;
// C:t366, F:t317 and I:t277 hit as the clip starts. Removal is three ticks later.
const REMOVAL_AFTER_EXPLOSION = 3;
// Use the three-player bands through two tiles (C:t145, D:t49, N:t55)
// pending solo hits at those distances. S5:t330 and H5:t351 give 7 at three tiles.
const EXPLOSION_DAMAGE_BY_DISTANCE = [56, 40, 24, 7];
// A direct kill is a queued death: its clip starts at max(processTick, last step + 2), not the shared
// three-tick floor, and it is removed two ticks into the clip. An ordinary kill processes at the
// lethal tick + 1, keeping its kill-tick step: G:t121–125, the Hard Mode melee kill at
// tob-hmt-5-packet-data-1(no-maiden).txt t7229–7233 and magic kills at tob-hmt-5-packet-data-2.txt
// t9170–9174 and t9251–9255. An overkill the hit queue promotes processes on the kill tick and loses
// that step; that follows the shared engine rule and is unverified for these adds.
const DEATH_ANIMATION_AFTER_STEP_TICKS = 2;
const REMOVAL_AFTER_DEATH_ANIMATION = 2;
// Blert.io: an add still chasing at Verzik's bat morph plays its ordinary death clip at the later of
// the morph and one tick after its last step (11 Normal and 10 Hard Mode removals at bat +2 after a
// last step at bat −1, 2 and 11 at bat +3 after a step on the bat tick), as tob-hmt-5-packet-data-1
// (no-maiden).txt #46462 does: step t7404, morph and 7998 at t7405, removed t7407.
const DISMISSAL_AFTER_STEP_TICKS = 1;
const NO_DAMAGE: EncounterTickResult = { environmentalDamages: [] };

interface VerzikNylocasState {
  /** The tick its explosion starts, once the fuse is lit or the timeout reached; null before. */
  explodesAt: number | null;
  /** The tick its dismissal death clip starts, once Verzik's bat has replaced her; null before. */
  dismissAt: number | null;
}
type VerzikNylocasActor = DefinedNpcActor<VerzikNylocasState>;

export const verzikNylocasDefinition = createNpcDefinition<VerzikNylocasState, undefined>({
  id: 'verzik-nylocas',
  deathPolicy: 'queued',
  deathAnimationAfterStepTicks: DEATH_ANIMATION_AFTER_STEP_TICKS,
});

export function isVerzikNylocas(npc: NpcActor): npc is VerzikNylocasActor {
  return verzikNylocasDefinition.isActor(npc);
}

interface VerzikNylocasVariant {
  readonly npcTypeId: number;
  readonly name: string;
}

export function createVerzikNylocas(input: {
  readonly id: string;
  readonly variant: VerzikNylocasVariant;
  readonly position: Coordinate;
  readonly tick: number;
}): VerzikNylocasActor {
  return verzikNylocasDefinition.createActor(
    {
      ...createVerzikNpc({
        id: input.id,
        npcTypeId: input.variant.npcTypeId,
        position: input.position,
        size: 2,
        hp: 25,
        tick: input.tick,
      }),
      archetypeId: input.variant.name,
      role: 'minion',
      formulaStats: structuredClone(VERZIK_NYLOCAS_STATS),
      blocksNpcMovement: false,
    },
    { explodesAt: null, dismissAt: null },
  );
}

/** Whether its explosion has started by `tick`: it plays out to its removal whatever else happens. */
export function isVerzikNylocasExploding(actor: VerzikNylocasActor, tick: number): boolean {
  return actor.alive && actor.state.explodesAt !== null && actor.state.explodesAt <= tick;
}

/** Whether one killed directly is due to leave: two ticks into its death clip (`removeNpcIfDue`). */
export function isVerzikNylocasRemovalDue(actor: VerzikNylocasActor, tick: number): boolean {
  return (
    !actor.alive &&
    actor.deathAnimationTick !== undefined &&
    tick >= actor.deathAnimationTick + REMOVAL_AFTER_DEATH_ANIMATION
  );
}

/**
 * Dismisses one still chasing when Verzik's bat replaces her: it leaves the fight (`beginAddExit`)
 * and plays its ordinary death clip at the later of `tick` and one tick after its last step.
 */
export function dismissVerzikNylocas(actor: VerzikNylocasActor, tick: number): void {
  const { state } = actor;
  if (!actor.alive || state.explodesAt !== null || state.dismissAt !== null) return;
  // One that never stepped has no floor and dies on the morph itself (no recorded case; simulator choice).
  state.dismissAt =
    actor.lastStepTick === undefined ? tick : Math.max(tick, actor.lastStepTick + DISMISSAL_AFTER_STEP_TICKS);
  beginAddExit(actor);
  startVerzikNylocasDismissalIfDue(actor, tick);
}

/** Starts a dismissed add's death clip once due: on the dismissal itself or at the start of a later turn. */
export function startVerzikNylocasDismissalIfDue(actor: VerzikNylocasActor, tick: number): void {
  const { dismissAt } = actor.state;
  if (actor.alive && dismissAt !== null && tick >= dismissAt) markNpcDead(actor, dismissAt);
}

/**
 * The blast's damage band for the player's pre-move tile: Chebyshev distance from the nearest
 * footprint tile, except on the south-east exterior diagonal, which takes one band further. That
 * exception is an empirical correction measured on Blert.io (Normal Mode 17/17: (2,−1) and (3,−2)
 * take the next band, (4,−3) nothing; Hard Mode 8/8 and 2/2), not a recovered server formula.
 */
function explosionBand(actor: VerzikNylocasActor, [x, y]: Coordinate): number {
  const dx = x - actor.position[0];
  const dy = y - actor.position[1];
  if (dx >= 2 && dx <= 4 && dy === 1 - dx) return dx;
  return chebyshevDistanceToRect(x, y, ...actor.position, actor.size);
}

/** Its step toward the player's pre-move tile, until the fuse is lit. */
export function moveVerzikNylocas(
  actor: VerzikNylocasActor,
  tick: number,
  playerPos: Coordinate,
): NpcMovementRequest[] {
  if (tick < (actor.spawnTick ?? 0) + APPROACH_DELAY || actor.state.explodesAt !== null) return [];
  if (footprintDistance(actor, playerPos) <= 1) return [];
  // In A:t36, C:t143 and four other cases, the last step from diagonal
  // contact aligns the footprint with the target before the fuse.
  if (chebyshevDistanceToRect(...playerPos, ...actor.position, actor.size) === 1) {
    return stepToTile(actor, playerPos, findNpcMeleeRoute);
  }
  // The other 548 steps take a diagonal-first route to the target's pre-move tile. Against the
  // east or north wall the 2x2 footprint cannot stand there, so it closes to melee contact instead.
  const step = stepToTile(actor, playerPos, findNpcTileRoute);
  return step.length > 0 ? step : stepToTile(actor, playerPos, findNpcMeleeRoute);
}

/**
 * Its turn: the removal after a blast, the fuse, then the blast itself. One killed before its blast
 * never explodes: the turn its kill leaves it (a step, if it was still chasing) lights no fuse.
 */
export function advanceVerzikNylocas(
  actor: VerzikNylocasActor,
  ctx: EncounterContext,
  /** False once Verzik has died: whether a new fuse can light during her death animation is unobserved. */
  canLightFuse = true,
): EncounterTickResult {
  if (!actor.alive) return NO_DAMAGE;
  const age = ctx.tick - (actor.spawnTick ?? 0);
  if (age < APPROACH_DELAY) return NO_DAMAGE;
  const { state } = actor;
  if (state.explodesAt !== null && ctx.tick === state.explodesAt + REMOVAL_AFTER_EXPLOSION) {
    ctx.despawnNpc(actor.id);
    return NO_DAMAGE;
  }
  if (state.explodesAt === null) {
    if (!canLightFuse || state.dismissAt !== null) return NO_DAMAGE;
    if (age >= TIMEOUT_FUSE_AGE || (age >= FUSE_READY_AGE && footprintDistance(actor, ctx.playerPos) <= 1)) {
      state.explodesAt = ctx.tick + FUSE_TICKS;
    } else {
      return NO_DAMAGE;
    }
  }
  if (ctx.tick !== state.explodesAt) return NO_DAMAGE;

  beginAddExit(actor);
  emitEncounterVisual(ctx.tickEvents, {
    animations: [{ actorId: actor.id, clipId: 'explode', delayCycles: 0 }],
    projectiles: [],
    graphics: [],
  });
  const baseDamage = EXPLOSION_DAMAGE_BY_DISTANCE[explosionBand(actor, ctx.playerPos)];
  return baseDamage === undefined
    ? NO_DAMAGE
    : { environmentalDamages: [{ source: 'Verzik Nylocas', attackType: 'typeless', baseDamage }] };
}
