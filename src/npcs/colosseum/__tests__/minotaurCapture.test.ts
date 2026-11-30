import { afterEach, expect, it } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import type { PlayerActor } from '../../../core/actors/PlayerActor';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { TickEvents } from '../../../core/events/TickEvents';
import { npcFootprintsOverlap } from '../../../core/npcOccupancy';
import type { NpcDefinitionContext } from '../../../core/npcs';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { WorldState } from '../../../core/WorldState';
import { getMonsterHp } from '../../../data/monsterData';
import { LobbyEncounter } from '../../../encounters/lobby/LobbyEncounter';
import { findProjectCacheZip, loadColosseumWaveArena } from '../../../test/helpers/colosseumCollision';
import { REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { Coordinate } from '../../../types/simulation';
import { createManticore, manticoreDefinition } from '../manticore';
import { createMinotaur, MINOTAUR_REMOVAL_DELAY_TICKS, minotaurDefinition } from '../minotaur';
import { createSerpentShaman, serpentShamanDefinition } from '../serpentShaman';
import { MINOTAUR_CAPTURE_LIVES, type MinotaurCaptureLife } from './fixtures/minotaurCapture';
import { RED_FLAG_MINOTAUR_RECORDED_LIVES, type RedFlagRecordingFrame } from './fixtures/redFlagMinotaurRecording';

/**
 * Replays every captured minotaur life through the production definition: its HP and passive
 * regeneration against every headbar, and (with the cache's pillars) its movement and its
 * melee/heal decisions on every tick before its killing hit. Other NPCs stand where the capture
 * has them; their HP is the top of their start-of-tick headbar bucket.
 */

const registration = minotaurDefinition.register(undefined);
// Cache NpcType sizes (research lane, RuneLite gameval names): jaguar 2, colossi/manticore/minotaur 3.
const SIZES: Readonly<Record<number, number>> = { 12810: 2, 12812: 3, 12817: 3, 12818: 3, 12819: 3 };
// Simulator policy for the warband (warband.ts): they do not block other NPCs.
const NON_BLOCKING = new Set([12814, 12815, 12816]);
const HEADBAR_WIDTH = 29;

const originalArena = getArenaConfig();
const originalUnbounded = getArenaAllowUnboundedFallback();
afterEach(() => setArenaConfig(originalArena, originalUnbounded));

/** RuneLite `OpponentInfoOverlay`'s headbar: `1 + floor(29 * hp / max)`, 0 when dead. */
function fillOf(hp: number, maxHp: number): number {
  return hp > 0 ? 1 + Math.floor((HEADBAR_WIDTH * hp) / maxHp) : 0;
}

/** The highest HP a headbar fill admits, so a threshold is never met on a guess. */
function topOfFill(fill: number, maxHp: number): number {
  if (fill >= HEADBAR_WIDTH + 1) return maxHp;
  return Math.ceil((fill * maxHp) / HEADBAR_WIDTH) - 1;
}

function stubNpc(index: number, npcId: number): NpcActor {
  const maxHp = getMonsterHp(npcId);
  if (maxHp === undefined) throw new TypeError(`Missing monster data for ${npcId}`);
  const npc: NpcActor = {
    id: `npc_${index}`,
    kind: 'npc',
    npcTypeId: npcId,
    archetypeId: 'capture_stub',
    size: SIZES[npcId] ?? 1,
    alive: true,
    position: [0, 0],
    previousPosition: [0, 0],
    facing: 0,
    vitals: { hp: maxHp, maxHp },
    history: new Map(),
    ...(NON_BLOCKING.has(npcId) ? { blocksNpcMovement: false } : {}),
    combat: {
      attackSpeed: 5,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
  // Server index order stands in for the engine's processing order.
  (npc as { processingOrder?: number }).processingOrder = index;
  return npc;
}

type Action = 'melee' | 'heal';
const label = (life: MinotaurCaptureLife, tick: number) => `${life.capture}:${tick}`;

/** Building an engine installs its own arena, so take the player before setting the Colosseum's. */
function lobbyPlayer() {
  return new SimulationEngine({ encounter: new LobbyEncounter() })['worldState'].getPlayer()!;
}

function replay(life: MinotaurCaptureLife, player = lobbyPlayer()) {
  const minotaur = createMinotaur({ id: 'minotaur', position: life.frames[0]!.end, spawnTick: life.addTick });
  const stubs = new Map<number, NpcActor>();
  const result = {
    hp: { checked: 0, mismatches: [] as string[], overkill: [] as string[], closedAtZero: false },
    movement: { scored: 0, mismatches: [] as string[] },
    actions: { observed: [] as string[], predicted: [] as string[] },
  };
  let killed = false;
  for (const frame of life.frames) {
    const { tick } = frame;
    const world = new WorldState();
    world.tick = tick;
    world.actors.set(player.id, player);
    player.position = [...frame.player];
    world.actors.set(minotaur.id, minotaur);
    for (const [index, npcId, start, end, fill] of frame.others) {
      const stub = stubs.get(index) ?? stubNpc(index, npcId);
      stubs.set(index, stub);
      // NPCs earlier in processing order have already moved this tick.
      stub.position = [...(index < life.index ? end : start)];
      stub.vitals = { ...stub.vitals, hp: topOfFill(fill, stub.vitals.maxHp) };
      stub.alive = fill > 0;
      world.actors.set(stub.id, stub);
    }
    world.occupancy.reconcile(world.getNpcs());

    // Its hits land first in its turn, as the engine's do.
    const fills: number[] = [];
    for (const [type, value] of frame.hits) {
      const { hp, maxHp } = minotaur.vitals;
      if (type !== 6 && value > hp) result.hp.overkill.push(label(life, tick));
      minotaur.vitals = { ...minotaur.vitals, hp: type === 6 ? Math.min(maxHp, hp + value) : Math.max(0, hp - value) };
      fills.push(fillOf(minotaur.vitals.hp, maxHp));
    }
    if (minotaur.vitals.hp === 0) killed = true;

    const context = (): NpcDefinitionContext => ({
      tick,
      world,
      tickEvents: new TickEvents(),
      random: () => 0.5,
      spawnNpc: () => undefined,
      despawnNpc: () => undefined,
      logEvent: () => undefined,
    });
    if (!killed && tick > life.addTick) {
      minotaur.position = [...frame.start];
      minotaur.previousPosition = [...frame.start];
      const step = registration.move(minotaur, context())[0]?.path.at(-1) ?? frame.start;
      result.movement.scored++;
      if (step[0] !== frame.end[0] || step[1] !== frame.end[1])
        result.movement.mismatches.push(`${label(life, tick)} ${frame.start}->${frame.end} model ${step}`);
    }
    minotaur.position = [...frame.end];
    if (!killed) {
      const tickContext = context();
      const attacks = registration.tick(minotaur, tickContext).npcAttacks ?? [];
      const healed = tickContext.tickEvents
        .flush()
        .filter(isEncounterVisualEvent)
        .some((event) => event.animations.some((cue) => cue.clipId === 'heal'));
      const predicted: Action | null = attacks.length > 0 ? 'melee' : healed ? 'heal' : null;
      const observed: Action | null = frame.seqs.includes(10843) ? 'melee' : frame.seqs.includes(10844) ? 'heal' : null;
      if (predicted) result.actions.predicted.push(`${label(life, tick)} ${predicted}`);
      if (observed) result.actions.observed.push(`${label(life, tick)} ${observed}`);
    }
    result.hp.checked += frame.fills.length;
    if (fills.join() !== frame.fills.join())
      result.hp.mismatches.push(`${label(life, tick)} model ${fills} capture ${frame.fills}`);
  }
  result.hp.closedAtZero = minotaur.vitals.hp === 0;
  return result;
}

it('closes every captured minotaur life at exactly 0 HP with +5 every 20 ticks from its spawn', () => {
  const results = MINOTAUR_CAPTURE_LIVES.map((life) => ({ life: label(life, life.addTick), ...replay(life).hp }));
  expect(results.reduce((sum, result) => sum + result.checked, 0)).toBe(340);
  expect(results.map(({ checked: _, ...result }) => result)).toEqual(
    MINOTAUR_CAPTURE_LIVES.map((life) => ({
      life: label(life, life.addTick),
      mismatches: [],
      overkill: [],
      closedAtZero: true,
    })),
  );
});

it('removes every captured minotaur four ticks after its death sequence', () => {
  expect(MINOTAUR_CAPTURE_LIVES.map((life) => life.removalTick - life.deathSeqTick)).toEqual(
    MINOTAUR_CAPTURE_LIVES.map(() => MINOTAUR_REMOVAL_DELAY_TICKS),
  );
});

const cachePath = findProjectCacheZip();

it.skipIf(skipWithoutRealCache())(
  'reproduces every captured melee and heal, and no other, around the real pillars',
  async () => {
    const player = lobbyPlayer();
    setArenaConfig(await loadColosseumWaveArena(cachePath!));
    const results = MINOTAUR_CAPTURE_LIVES.map((life) => replay(life, player).actions);
    // C:2478 is the one heal. The negative witnesses C:2707 (javelin at 1-19/30 for 24 ready ticks),
    // C:2929 (manticore at 2-5/30) and A:2711 are out of center line of sight; A:4311 and A:3314 are
    // 9-10 tiles from it.
    expect(results.flatMap((result) => result.predicted)).toEqual(results.flatMap((result) => result.observed));
    expect(results.flatMap((result) => result.observed).filter((entry) => entry.endsWith('heal'))).toEqual([
      'C:2478 heal',
    ]);
    expect(results.flatMap((result) => result.observed)).toHaveLength(67);
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it.skipIf(skipWithoutRealCache())(
  'walks every captured minotaur step with the generic greedy combat step',
  async () => {
    const player = lobbyPlayer();
    setArenaConfig(await loadColosseumWaveArena(cachePath!));
    const results = MINOTAUR_CAPTURE_LIVES.map((life) => replay(life, player).movement);
    const tally = results.reduce(
      (sum, result) => ({
        scored: sum.scored + result.scored,
        mismatches: [...sum.mismatches, ...result.mismatches],
      }),
      { scored: 0, mismatches: [] as string[] },
    );
    expect(tally).toEqual({ scored: 937, mismatches: [] });
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

/**
 * The one recorded Red Flag run (`fixtures/redFlagMinotaurRecording.ts`), replayed a step at a time.
 * `mover` is the minotaur or an index into `frame.others` (listed in processing order, the minotaur
 * between those before and after it). The world is as that move sees it: NPCs processed before the
 * mover on their end tiles, the rest on their start tiles, every one flagging its tiles except the
 * Red Flag minotaur, and an NPC removed this tick (at its own turn) only for those processed before it.
 */
type RecordedMover = 'minotaur' | number;

// Spawned long before the scored steps, so no add+1 step rule applies to them.
const OTHER_SPAWN_TICK = -100;
const RECORDED_MOVERS: Readonly<
  Record<number, { create: (position: Coordinate) => NpcActor; move: typeof registration.move }>
> = {
  12811: {
    create: (position) => createSerpentShaman({ id: 'mover', position, spawnTick: OTHER_SPAWN_TICK }),
    move: serpentShamanDefinition.register(undefined).move,
  },
  12818: {
    create: (position) => createManticore({ id: 'mover', position, spawnTick: OTHER_SPAWN_TICK, firstStyle: 'magic' }),
    move: manticoreDefinition.register(undefined).move,
  },
};

function recordedStep(frame: RedFlagRecordingFrame, player: PlayerActor, routefinding: boolean, mover: RecordedMover) {
  const world = new WorldState();
  world.tick = frame.tick;
  world.actors.set(player.id, player);
  player.position = [...frame.player];
  const minotaurOrder = frame.others.filter(([, before]) => before).length - 0.5;
  const moverOrder = mover === 'minotaur' ? minotaurOrder : mover;
  const minotaur = createMinotaur({
    id: 'minotaur',
    position: minotaurOrder < moverOrder ? frame.end : frame.start,
    spawnTick: 0,
    routefinding,
  });
  world.actors.set(minotaur.id, minotaur);
  const others: NpcActor[] = [];
  frame.others.forEach(([npcId, , start, end, removed], index) => {
    if (index === mover || (removed && index < moverOrder)) return;
    const stub = stubNpc(index, npcId);
    stub.position = [...(index < moverOrder ? end : start)];
    world.actors.set(stub.id, stub);
    others.push(stub);
  });
  let actor: NpcActor = minotaur;
  let move = registration.move;
  if (mover !== 'minotaur') {
    const [npcId, , start] = frame.others[mover]!;
    const recorded = RECORDED_MOVERS[npcId];
    if (!recorded) throw new TypeError(`No recorded mover for ${npcId}`);
    actor = recorded.create(start);
    move = recorded.move;
    world.actors.set(actor.id, actor);
  }
  world.occupancy.reconcile(world.getNpcs());
  const context: NpcDefinitionContext = {
    tick: frame.tick,
    world,
    tickEvents: new TickEvents(),
    random: () => 0.5,
    spawnNpc: () => undefined,
    despawnNpc: () => undefined,
    logEvent: () => undefined,
  };
  const from = mover === 'minotaur' ? frame.start : frame.others[mover]![2];
  const step: Coordinate = move(actor, context)[0]?.path.at(-1) ?? from;
  const into = (tile: Readonly<Coordinate>) =>
    others.filter((other) => npcFootprintsOverlap({ position: [...tile], size: actor.size }, other));
  return { step, into };
}

const redFlagFrames = RED_FLAG_MINOTAUR_RECORDED_LIVES.flatMap((life) =>
  life.frames.filter((frame) => frame.tick > 0).map((frame) => ({ wave: life.wave, frame })),
);

it.skipIf(skipWithoutRealCache())(
  'walks every recorded Red Flag minotaur step, through other NPCs, around the real pillars',
  async () => {
    const player = lobbyPlayer();
    setArenaConfig(await loadColosseumWaveArena(cachePath!));
    const mismatches = redFlagFrames.flatMap(({ wave, frame }) => {
      const { step } = recordedStep(frame, player, true, 'minotaur');
      return step.join() === frame.end.join() ? [] : [`wave ${wave} +${frame.tick}: ${frame.end} model ${step}`];
    });
    expect({ scored: redFlagFrames.length, mismatches }).toEqual({ scored: 83, mismatches: [] });
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it.skipIf(skipWithoutRealCache())(
  'steps into a live NPC from a clear tile with Red Flag, where 12812 steps clear of it',
  async () => {
    const player = lobbyPlayer();
    setArenaConfig(await loadColosseumWaveArena(cachePath!));
    // The recorded steps from clear of every NPC into one: both manticores at once, then the shaman twice.
    const entries = redFlagFrames.filter(({ frame }) => {
      const { into } = recordedStep(frame, player, true, 'minotaur');
      return into(frame.start).length === 0 && into(frame.end).length > 0;
    });
    expect(entries.map(({ wave, frame }) => `wave ${wave} +${frame.tick}`)).toEqual([
      'wave 10 +12',
      'wave 11 +5',
      'wave 11 +13',
    ]);
    for (const { frame } of entries) {
      const redFlag = recordedStep(frame, player, true, 'minotaur');
      expect(redFlag.step).toEqual(frame.end);
      expect(redFlag.into(redFlag.step).length).toBeGreaterThan(0);
      // 12812 takes another greedy step that stays clear (as in all 937 captured steps above).
      const ordinary = recordedStep(frame, player, false, 'minotaur');
      expect(ordinary.step).not.toEqual(frame.end);
      expect(ordinary.into(ordinary.step)).toEqual([]);
    }
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);

it.skipIf(skipWithoutRealCache())(
  'moves the NPCs a Red Flag minotaur overlaps as recorded, into and along it',
  async () => {
    const player = lobbyPlayer();
    setArenaConfig(await loadColosseumWaveArena(cachePath!));
    const footprint = (position: Readonly<Coordinate>, size: number) => ({
      position: [...position] as Coordinate,
      size,
    });
    const overlapped = redFlagFrames.flatMap(({ wave, frame }) =>
      frame.others.flatMap(([npcId, , start, end, removed], index) => {
        const size = SIZES[npcId] ?? 1;
        const touches = [start, end].some((tile) =>
          [frame.start, frame.end].some((own) => npcFootprintsOverlap(footprint(tile, size), footprint(own, 3))),
        );
        return touches && !removed ? [{ wave, frame, index }] : [];
      }),
    );
    const replay = (routefinding: boolean) =>
      overlapped.flatMap(({ wave, frame, index }) => {
        const { step } = recordedStep(frame, player, routefinding, index);
        const [npcId, , start, end] = frame.others[index]!;
        return step.join() === end.join()
          ? []
          : [`wave ${wave} +${frame.tick} ${npcId} ${start}->${end} model ${step}`];
      });
    // The shaman it stands on keeps its tile (it has reach); the manticores walk into it and along its
    // tiles. Had it blocked them as 12812 does, those manticore steps would all be refused.
    expect({ scored: overlapped.length, mismatches: replay(true) }).toEqual({ scored: 72, mismatches: [] });
    expect(replay(false)).toHaveLength(6);
  },
  REAL_CACHE_TEST_TIMEOUT_MS,
);
