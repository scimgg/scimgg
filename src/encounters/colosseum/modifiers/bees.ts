import type { EncounterModifierTier } from '../../../core/encounters/encounterFactory';
import type { EnvironmentalDamage } from '../../../core/encounters/types';
import {
  type EncounterVisualBatch,
  emitEncounterVisual,
  type NpcProjectileCue,
} from '../../../core/events/encounterVisual';
import { canNpcActThisTurn, reviveNpc } from '../../../core/npcDeath';
import { isArenaFootprintWalkable } from '../../../core/npcMovementCollision';
import { findNpcTileRoute, isCoordinateInsideFootprint } from '../../../core/npcRouteFinding';
import { createNpcDefinition, type DefinedNpcActor } from '../../../core/npcs';
import { createColosseumActor } from '../../../npcs/colosseum/actors';
import { COLOSSEUM_SPOTANIMS } from '../../../npcs/colosseum/constants';
import type { Coordinate } from '../../../types/simulation';

export const BEES_DAMAGE_SOURCE = 'Bees';
export const BEE_STEP_INTERVAL_TICKS = 2;
/** VERIFIED grid in all 320 A/B crawls: six potential steps, then choose a fresh destination. */
export const BEE_WINDOW_TICKS = 12;
/** MODEL: smallest SW-centered square covering reached-window offsets, including B's +6 X. */
export const BEE_DESTINATION_RADIUS = 6;
/**
 * VERIFIED in all 21 A/B kills: the death sequence (10824) -> teleport is +3. The sequence itself follows
 * the queued-death rule (`deathPolicy`), so killing-hit -> teleport spans +3..+6.
 */
export const BEE_DEATH_SEQUENCE_TELEPORT_TICKS = 3;
/** VERIFIED: every complete teleport -> first crawl interval is +55 (14 samples: A 4, B 10). */
export const BEE_RESPAWN_PAUSE_TICKS = 55;

/**
 * MODEL: distinct draws from the nine observed tiles, not a recovered spawn distribution.
 * B wave 5–8 spawns and A:4984, converted by Colosseum origin (1792,3072); no axis flip.
 */
export const COLOSSEUM_BEE_SPAWN_TILES: readonly Readonly<Coordinate>[] = [
  [26, 30],
  [34, 32],
  [31, 39],
  [37, 34],
  [38, 32],
  [38, 36],
  [34, 38],
  [37, 32],
  [36, 38],
];

interface BeeState {
  readonly spawnPosition: Coordinate;
  nextStepTick: number;
  nextWindowTick: number;
  destination: Coordinate | null;
  teleportAt: number | null;
  resumeAt: number | null;
  /** Tick of the killing hit; the swarm still stings once on the following tick (B:3402->3403). */
  defeatedTick: number | null;
}
export type BeeActor = DefinedNpcActor<BeeState>;

export const canBeeOccupy = isArenaFootprintWalkable;

function chooseDestination(player: Coordinate, size: number, random: () => number): Coordinate | null {
  const candidates: Coordinate[] = [];
  for (let dx = -BEE_DESTINATION_RADIUS; dx <= BEE_DESTINATION_RADIUS; dx++) {
    for (let dy = -BEE_DESTINATION_RADIUS; dy <= BEE_DESTINATION_RADIUS; dy++) {
      const tile: Coordinate = [player[0] + dx, player[1] + dy];
      if (canBeeOccupy(tile, size)) candidates.push(tile);
    }
  }
  // Equivalent to rerolling invalid footprints, without an unbounded loop.
  return candidates.length === 0 ? null : candidates[Math.floor(random() * candidates.length)]!;
}

export const beesDefinition = createNpcDefinition<BeeState, undefined>({
  id: 'colosseum-bees',
  // The death sequence starts at max(K+1, last crawl+3), or on K when the hit queue promotes the death
  // (B:3200, a 1 then a 0 splat): 21/21 A/B kills. A swarm killed in its hit queue still crawls on K
  // (7 of them, e.g. B:2741).
  deathPolicy: 'queued',
  onDefeated: ({ actor, defeat }) => {
    actor.state.defeatedTick = defeat.tick;
    actor.state.resumeAt = null;
    actor.state.destination = null;
  },
  // The cache-backed death clip is 10824. Keep the actor for its own respawn, not a new swarm.
  onDeathAnimation: ({ actor, context }) => {
    actor.state.teleportAt = context.tick + BEE_DEATH_SEQUENCE_TELEPORT_TICKS;
  },
  move: ({ actor, context }) => {
    const player = context.world.getPlayer();
    if (!canNpcActThisTurn(actor, context.tick) || !player?.alive) return [];
    const state = actor.state;
    if (context.tick >= state.nextWindowTick) {
      const start =
        state.nextWindowTick + BEE_WINDOW_TICKS * Math.floor((context.tick - state.nextWindowTick) / BEE_WINDOW_TICKS);
      state.nextWindowTick = start + BEE_WINDOW_TICKS;
      state.nextStepTick = start;
      // A:4985 moves away from the player; B:3102 retains its destination through a pillar detour.
      state.destination = chooseDestination(player.position, actor.size, context.random);
    }
    if (context.tick < state.nextStepTick || (context.tick - state.nextStepTick) % BEE_STEP_INTERVAL_TICKS !== 0) {
      return [];
    }
    state.nextStepTick = context.tick + BEE_STEP_INTERVAL_TICKS;
    if (!state.destination) return [];
    // Fixed destination, not a live chase or under-player hold. Static arena collision only;
    // neither footprint occupancy nor the route checks other NPCs.
    const route = findNpcTileRoute({
      source: actor.position,
      destination: state.destination,
      size: actor.size,
      canOccupy: canBeeOccupy,
      moveNear: false,
    });
    const next = route.kind === 'exact' ? route.steps[0] : undefined;
    if (!next) return [];
    return [{ npcId: actor.id, path: [next] }];
  },
  resolveLocalEffects: ({ actor, context }) => {
    const player = context.world.getPlayer();
    // CAPTURE-FIT: a swarm killed on tick K still stings on K+1 (B:3402 kill, B:3403 sting) and not
    // from K+2 (B:2694, B:3404). With this, all 15 stings in B are reproduced.
    const lastSting = !actor.alive && actor.state.defeatedTick === context.tick - 1;
    if ((!actor.alive && !lastSting) || !player?.alive || actor.spawnTick === context.tick) return [];
    // The engine sets previousPosition before NPC movement; player movement has not run yet.
    // B:3098/3109/3127–3132/3400 fit the SW-anchored 2x2 footprint, without engagement state.
    // B:3105/3125 enter only after movement, so must not sting on that tick.
    const footprint = actor.alive ? actor.previousPosition : actor.position;
    if (!isCoordinateInsideFootprint(footprint, actor.size, player.position)) return [];
    emitEncounterVisual(context.tickEvents, {
      animations: [{ actorId: actor.id, clipId: 'attack', delayCycles: 0 }],
      projectiles: [],
      graphics: [],
    });
    const protectedByAntipoison = player.poisonState.poisonVarp < 0;
    const damage: EnvironmentalDamage = {
      // B tier II: 5..10 while antipoison AND Relentless III were active. Same range at every tier.
      // Without antipoison: 10..20 MODEL (Wiki Bee Swarm oldid=15211088 says antipoison halves it).
      baseDamage: protectedByAntipoison ? [5, 10] : [10, 20],
      attackType: 'typeless',
      source: BEES_DAMAGE_SOURCE,
      playerPosition: [...player.position],
      // No `recoilTargetId`: bees are immune to recoil (/w/Category:Monsters_immune_to_recoil, read 2026-11-27).
      // Existing ordinary-poison scale: ceil(severity/5); severity 5 starts at one damage.
      ...(!protectedByAntipoison ? { applyPoison: 5 } : {}),
      // Each sting is hitsplat 65, the green poison splat (cache 2772 definition 65 shows as 68, sprite
      // 1360) and silent, as Duke's bile pools.
      hitsplatType: 'poison',
    };
    return [damage];
  },
});

/** Called before NPC movement so the first resumed crawl can occur exactly at teleport+55. */
export function advanceBeeRespawn(actor: BeeActor, tick: number): void {
  const state = actor.state;
  if (state.teleportAt !== null && tick >= state.teleportAt) {
    actor.position = [...state.spawnPosition];
    actor.previousPosition = [...state.spawnPosition];
    actor.movementPath = [];
    state.resumeAt = state.teleportAt + BEE_RESPAWN_PAUSE_TICKS;
    state.teleportAt = null;
  }
  if (state.resumeAt !== null && tick >= state.resumeAt) {
    // A new life: the death record goes, and hits queued against the last life cannot land on this one.
    reviveNpc(actor);
    state.defeatedTick = null;
    actor.vitals.hp = actor.vitals.maxHp;
    actor.despawnTick = undefined;
    actor.debuffs = undefined;
    state.nextStepTick = state.resumeAt;
    state.nextWindowTick = state.resumeAt;
    state.destination = null;
    state.resumeAt = null;
  }
}

/** One distinct spawn tile per swarm, drawn when the jars are thrown (`BEE_JAR_LEAD_TICKS` before the swarms). */
export function drawBeeSpawnTiles(tier: EncounterModifierTier, random: () => number): Coordinate[] {
  const available = COLOSSEUM_BEE_SPAWN_TILES.map((tile): Coordinate => [...tile]);
  return Array.from({ length: tier }, () => available.splice(Math.floor(random() * available.length), 1)[0]!);
}

/**
 * VERIFIED (9/9 jars: A:4979; B:2361, 2630 x2, 2975 x2, 3347 x3): each swarm arrives in a jar thrown five ticks
 * before it is added (A:4979 -> 4984, B:2361 -> 2366), flying from five tiles north of its south-west tile onto
 * that tile, where the jar's impact plays as it lands.
 */
export const BEE_JAR_LEAD_TICKS = 5;
const BEE_JAR_THROW_DISTANCE_TILES = 5;
const BEE_JAR_PROJECTILE = {
  spotAnimId: COLOSSEUM_SPOTANIMS.beeJarTravel,
  startDelayCycles: 0,
  endDelayCycles: 120,
  slope: 20,
  startOffset: 1,
  startHeight: 400,
  endHeight: 0,
} as const satisfies Omit<NpcProjectileCue, 'sourcePosition' | 'target'>;
/** The impact map_anim: `delay=120` (the flight's end), `height=1`, on the swarm's south-west tile (9/9). */
const BEE_JAR_IMPACT_HEIGHT = 1;

/** The jars for swarms that will be added on `tiles` `BEE_JAR_LEAD_TICKS` from now. */
export function beeJarVisual(tiles: readonly Readonly<Coordinate>[]): EncounterVisualBatch {
  return {
    animations: [],
    projectiles: tiles.map(([x, y]) => ({
      ...BEE_JAR_PROJECTILE,
      sourcePosition: [x + 0.5, y + BEE_JAR_THROW_DISTANCE_TILES + 0.5],
      target: { kind: 'tile', position: [x, y] },
    })),
    graphics: tiles.map(([x, y]) => ({
      spotAnimId: COLOSSEUM_SPOTANIMS.beeJarImpact,
      target: { kind: 'tile', position: [x, y] },
      delayCycles: BEE_JAR_PROJECTILE.endDelayCycles,
      height: BEE_JAR_IMPACT_HEIGHT,
    })),
  };
}

export function createBeeSwarms(input: {
  readonly tiles: readonly Readonly<Coordinate>[];
  readonly tick: number;
  readonly idPrefix: string;
}): BeeActor[] {
  return input.tiles.map((tile, index) => {
    const position: Coordinate = [tile[0], tile[1]];
    return beesDefinition.createActor(
      { ...createColosseumActor('bees', `${input.idPrefix}_${index}`, position), spawnTick: input.tick },
      {
        spawnPosition: [...position],
        nextStepTick: input.tick + 1,
        nextWindowTick: input.tick + 1,
        destination: null,
        teleportAt: null,
        resumeAt: null,
        defeatedTick: null,
      },
    );
  });
}
