import type { NpcActor } from '../../core/actors/NpcActor';
import { chebyshevDistanceToRect } from '../../core/combat/chebyshevDistance';
import type {
  EncounterContext,
  EncounterPartyMember,
  EncounterTickResult,
  NpcMovementRequest,
} from '../../core/encounters/types';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { markNpcDead } from '../../core/npcDeath';
import { findNpcMeleeRoute, findNpcTileRoute } from '../../core/npcRouteFinding';
import { createNpcDefinition, type DefinedNpcActor } from '../../core/npcs';
import { requireMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';
import { beginAddExit, createVerzikNpc, footprintDistance, stepToTile, VERZIK_ADD_STATS } from './actors';
import { verzikNylocasBlast, verzikNylocasHp } from './scaling';

/**
 * Verzik's combat Nylocas (Ischyros, Toxobolos, Hagios): each chases one player, lights a
 * fuse on contact with that player or explodes on a timeout, and leaves three ticks after the blast, which
 * hits everyone in reach. One killed first dies instead, and leaves two ticks into its death clip. When to
 * summon one, which variant, whom it chases, and what happens to survivors at a phase boundary stay with the
 * encounter.
 */

// 57 of 59 captured adds take their first step at +3. H:t406–410 has two at +4.
export const VERZIK_NYLOCAS_APPROACH_DELAY = 3;
// S8:t291–299 and S10:t502–512 show contact before age +5 failing to start the fuse.
export const VERZIK_NYLOCAS_FUSE_AGE = 5;
// S8:t475 steps diagonally adjacent and keeps chasing until cardinal contact at t479.
// Without contact one lights its fuse at age 24 and explodes at 26. On Blert.io all 35 Normal Mode adds
// removed at age 29–30 leave 26 ticks after their first step (here at +3); 29 had no contact on their
// final step, and 15 of those moved 22 steps with no recorded attack on them. Blert records no
// explosion sequence, so the blast tick is inferred from the packet-backed three-tick removal delay.
// The Wiki's Verzik Vitur article describes an explosion when the timer runs out.
export const VERZIK_NYLOCAS_FUSE_TICKS = 2;
export const VERZIK_NYLOCAS_TIMEOUT_AGE = 24;
// C:t366, F:t317 and I:t277 hit as the clip starts. Removal is three ticks later.
const REMOVAL_AFTER_EXPLOSION = 3;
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
  readonly raidScale: number;
}): VerzikNylocasActor {
  return verzikNylocasDefinition.createActor(
    {
      ...createVerzikNpc({
        id: input.id,
        npcTypeId: input.variant.npcTypeId,
        position: input.position,
        size: 2,
        hp: verzikNylocasHp(input.raidScale),
        tick: input.tick,
      }),
      archetypeId: input.variant.name,
      role: 'minion',
      formulaStats: {
        ...requireMonsterFormulaStats(input.variant.npcTypeId),
        // Their infoboxes give 0 for every level (https://oldschool.runescape.wiki/w/Nylocas_Ischyros?oldid=15359977,
        // /w/Nylocas_Toxobolos?oldid=15359978, /w/Nylocas_Hagios?oldid=15372974). Kept at the webs' 1.
        levels: { ...VERZIK_ADD_STATS.levels },
      },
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
 * The blast's damage band for a player's pre-move tile: Chebyshev distance from the nearest
 * footprint tile, except on the south-east exterior diagonal, which takes one band further. That
 * exception is an empirical correction measured on Blert.io (Normal Mode 17/17: (2,−1) and (3,−2)
 * take the next band, (4,−3) nothing; Hard Mode 8/8 and 2/2), not a recovered server formula.
 */
function explosionBand(actor: Pick<NpcActor, 'position' | 'size'>, [x, y]: Coordinate): number {
  const dx = x - actor.position[0];
  const dy = y - actor.position[1];
  if (dx >= 2 && dx <= 4 && dy === 1 - dx) return dx;
  return chebyshevDistanceToRect(x, y, ...actor.position, actor.size);
}

/** What the blast of one there deals to someone on `tile`, or undefined out of its reach. */
export const verzikNylocasBlastDamage = (
  nylocas: Pick<NpcActor, 'position' | 'size'>,
  tile: Coordinate,
  raidScale: number,
): number | undefined => verzikNylocasBlast(raidScale)[explosionBand(nylocas, tile)];

/** In contact with the player it chases, on their pre-move `tile`: it stops, and its fuse lights once it is old enough. */
export const touchesVerzikNylocas = (nylocas: Pick<NpcActor, 'position' | 'size'>, tile: Coordinate): boolean =>
  footprintDistance(nylocas, tile) <= 1;

/** Its step toward its target's pre-move tile, until the fuse is lit. */
export function moveVerzikNylocas(
  actor: VerzikNylocasActor,
  tick: number,
  targetTile: Coordinate,
): NpcMovementRequest[] {
  if (tick < (actor.spawnTick ?? 0) + VERZIK_NYLOCAS_APPROACH_DELAY || actor.state.explodesAt !== null) return [];
  return chaseVerzikNylocasTarget(actor, targetTile);
}

/** The step one still chasing takes toward `targetTile`. */
export function chaseVerzikNylocasTarget(
  actor: Pick<NpcActor, 'id' | 'position' | 'size'>,
  targetTile: Coordinate,
): NpcMovementRequest[] {
  if (touchesVerzikNylocas(actor, targetTile)) return [];
  // In A:t36, C:t143 and four other cases, the last step from diagonal
  // contact aligns the footprint with the target before the fuse.
  if (chebyshevDistanceToRect(...targetTile, ...actor.position, actor.size) === 1) {
    return stepToTile(actor, targetTile, findNpcMeleeRoute);
  }
  // The other 548 steps take a diagonal-first route to the target's pre-move tile. Against the
  // east or north wall the 2x2 footprint cannot stand there, so it closes to melee contact instead.
  const step = stepToTile(actor, targetTile, findNpcTileRoute);
  return step.length > 0 ? step : stepToTile(actor, targetTile, findNpcMeleeRoute);
}

/**
 * Its turn: the removal after a blast, the fuse, then the blast itself. One killed before its blast
 * never explodes: the turn its kill leaves it (a step, if it was still chasing) lights no fuse.
 */
export function advanceVerzikNylocas(
  actor: VerzikNylocasActor,
  ctx: EncounterContext,
  /** The pre-move tile of the player it chases: contact with anyone else lights nothing. */
  targetTile: Coordinate,
  /** Whom the blast can hit. */
  players: readonly EncounterPartyMember[],
  raidScale: number,
  /** False once Verzik has died: whether a new fuse can light during her death animation is unobserved. */
  canLightFuse: boolean,
): EncounterTickResult {
  if (!actor.alive) return NO_DAMAGE;
  const age = ctx.tick - (actor.spawnTick ?? 0);
  if (age < VERZIK_NYLOCAS_APPROACH_DELAY) return NO_DAMAGE;
  const { state } = actor;
  if (state.explodesAt !== null && ctx.tick === state.explodesAt + REMOVAL_AFTER_EXPLOSION) {
    ctx.despawnNpc(actor.id);
    return NO_DAMAGE;
  }
  if (state.explodesAt === null) {
    if (!canLightFuse || state.dismissAt !== null) return NO_DAMAGE;
    if (
      age >= VERZIK_NYLOCAS_TIMEOUT_AGE ||
      (age >= VERZIK_NYLOCAS_FUSE_AGE && touchesVerzikNylocas(actor, targetTile))
    ) {
      state.explodesAt = ctx.tick + VERZIK_NYLOCAS_FUSE_TICKS;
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
  return {
    environmentalDamages: players.flatMap(({ id, position }) => {
      const baseDamage = verzikNylocasBlastDamage(actor, position, raidScale);
      return baseDamage === undefined
        ? []
        : [{ targetId: id, source: 'Verzik Nylocas', attackType: 'typeless' as const, baseDamage }];
    }),
  };
}
