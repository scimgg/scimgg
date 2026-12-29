import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../../core/constants';
import {
  ENCOUNTER_VISUAL_EVENT,
  type EncounterVisualEvent,
  isEncounterVisualEvent,
} from '../../../core/events/encounterVisual';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { RUNE } from '../../../data/spellRunes';
import { WHISPERER_ID, WHISPERER_NPC_ID, WHISPERER_TENTACLE_NPC_ID } from '../../../npcs/whisperer/whisperer';
import type { NpcAnimationSet, SkeletalClipRef } from '../../../render/npc/animationTypes';
import { NpcAnimationController } from '../../../render/npc/NpcAnimationController';
import type { CacheInfo } from '../../../rs/cache/CacheInfo';
import { SeqType } from '../../../rs/config/seqtype/SeqType';
import type { SkeletalSeq } from '../../../rs/model/skeletal/SkeletalSeq';
import type { Coordinate } from '../../../types/simulation';
import * as C from '../constants';
import { WHISPERER_START_PHASE_KEY } from '../controls';
import { WHISPERER_RENDER_CONFIG } from '../renderConfig';
import { SEED_PATTERNS } from '../specials/seeds';
import { rowSpots } from '../tentacles';
import { volleyPattern, volleyStyles } from '../volley';
import {
  AWAKENED_BINDS,
  AWAKENED_ENRAGE,
  AWAKENED_ENRAGE_FRAMES,
  AWAKENED_FAILED_SEEDS_FRAMES,
  AWAKENED_LEECH,
  AWAKENED_ROWS,
  AWAKENED_SCREECH_CLOSES,
  AWAKENED_SEEDS,
  AWAKENED_SOUL_TILES,
  AWAKENED_SOULS_DAMAGE,
  AWAKENED_SOULS_PRAYER,
  AWAKENED_SPECIALS,
  AWAKENED_TENTACLE_RISE,
  AWAKENED_VOLLEY_FRAMES,
  AWAKENED_VOLLEYS,
} from './fixtures/awakenedCapture';
import { playUntil } from './fixtures/playUntil';
import { RisingWhisperer } from './fixtures/risingWhisperer';
import {
  CAPTURE_CLIP_FRAMES,
  CAPTURE_CROSSINGS,
  CAPTURE_ENRAGE,
  CAPTURE_LIGHT_SEEDS,
  CAPTURE_SPECIALS,
  CAPTURE_TENTACLE,
  CAPTURE_TENTACLE_RISES,
  CAPTURE_TILES,
  CAPTURE_VOLLEY_SHOTS,
  CAPTURE_VOLLEYS,
  CAPTURE_WAVE_DELAYS,
} from './fixtures/whispererCapture';

let arena: ReturnType<typeof getArenaConfig>;
let unbounded: boolean;
beforeEach(() => {
  arena = getArenaConfig();
  unbounded = getArenaAllowUnboundedFallback();
  setArenaConfig({ bounds: null, collisionMap: null, walkableTiles: null }, true);
});
afterEach(() => {
  setArenaConfig(arena, unbounded);
});

/** Every cue of a run started at `phase`, with ticks counted from its start. */
function cuesOf(phase: string, ticks: number, startPos?: Coordinate, seed = 7) {
  const engine = new SimulationEngine({
    encounter: new RisingWhisperer(seed),
    mechanics: { infiniteHealth: true, [WHISPERER_START_PHASE_KEY]: phase },
    ...(startPos ? { startPos } : {}),
  });
  const started = engine.getState().currentTick;
  const cues: { tick: number; cue: EncounterVisualEvent }[] = [];
  for (let i = 0; i < ticks; i++) {
    engine.advanceTick(engine.getState().playerPosition);
    for (const event of engine.getLastTickEvents()) {
      if (event.type !== ENCOUNTER_VISUAL_EVENT) continue;
      // The scene drops a batch with a value out of range without a word.
      if (!isEncounterVisualEvent(event)) throw new TypeError(`The scene drops ${JSON.stringify(event)}`);
      cues.push({ tick: engine.getState().currentTick - started, cue: event });
    }
  }
  return cues;
}

const clipTicks = (cues: ReturnType<typeof cuesOf>, clip: string) =>
  cues.filter(({ cue }) => cue.animations.some(({ clipId }) => clipId === clip)).map(({ tick }) => tick);

/** Length, `frameStep` and forced priority of her sequences in pinned cache 2772. */
const BOSS_SEQS: Readonly<Record<number, readonly [length: number, frameStep: number, forcedPriority: number]>> = {
  10227: [120, 1, 3],
  10230: [120, -1, 5],
  10234: [60, -1, 7],
  10237: [60, -1, 7],
  10238: [60, -1, 7],
  10243: [60, -1, 7],
  10244: [60, -1, 7],
  10247: [60, 1, 7],
  10248: [60, 1, 7],
  10250: [60, 1, 7],
  10251: [90, 90, 7],
  10252: [120, 1, 7],
  10254: [150, -1, 7],
  10256: [60, 1, 7],
  10257: [90, 90, 7],
  10259: [120, 1, 7],
};

const CACHE_INFO: CacheInfo = {
  name: 'test',
  game: 'oldschool',
  environment: 'test',
  revision: 0,
  timestamp: '1970-01-01T00:00:00.000Z',
  size: 0,
};

function bossClip(seqId: number, loops: boolean): SkeletalClipRef {
  const [skeletalEnd, frameStep, forcedPriority] = BOSS_SEQS[seqId];
  const seqType = Object.assign(new SeqType(seqId, CACHE_INFO), { frameStep, forcedPriority });
  return {
    kind: 'skeletal',
    id: String(seqId),
    seqId,
    seqType,
    seq: {} as SkeletalSeq,
    skeletalStart: 0,
    skeletalEnd,
    loops,
  };
}

/** The clip and frame her model shows 2 cycles into each tick, through the renderer's own controller. */
function bossFrames(cues: ReturnType<typeof cuesOf>, ticks: number): (readonly [number, number] | null)[] {
  const config = WHISPERER_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === WHISPERER_NPC_ID);
  const clips = Object.fromEntries(
    Object.entries(config?.attackClips ?? {}).map(([clipId, seqId]) => [
      clipId,
      bossClip(seqId, config?.loopingAttackClips?.includes(clipId) === true),
    ]),
  );
  const animationSet: NpcAnimationSet = { idle: bossClip(10230, false), attackClips: clips };
  const still = () => {};
  const controller = new NpcAnimationController({
    animationSet,
    modelAdapter: {
      resetPose: still,
      applyFrame: still,
      applyFrameInterleaved: still,
      applySkeletal: still,
      resize: still,
      commitPose: still,
    },
  });
  const frames: (readonly [number, number] | null)[] = [];
  for (let tick = 0; tick <= ticks; tick++) {
    for (const { cue } of cues.filter((entry) => entry.tick === tick)) {
      for (const { actorId, clipId, delayCycles } of cue.animations) {
        if (actorId === WHISPERER_ID) controller.triggerAttack({ clip: clips[clipId], delayClientTicks: delayCycles });
      }
    }
    for (let cycle = 0; cycle < 30; cycle++) {
      controller.update({
        deltaMs: 20,
        speedMultiplier: 1,
        turn: { isTurning: false, turnDeltaSigned: 0 },
        movement: { isMoving: false },
      });
      if (cycle !== 2) continue;
      const state = controller.getFrameState();
      frames.push(state && state.seqId !== 10230 ? [state.seqId, state.currentFrameIndex] : null);
    }
  }
  return frames;
}

describe('recorded facts of the regular fight', () => {
  it.each(
    CAPTURE_CLIP_FRAMES,
  )('shows her recorded clip and frame on every tick: $special, from its $from', (capture) => {
    const { special, from, frames } = capture;
    // Far enough that her chase does not reach the player within the frames.
    const cues = cuesOf(special, 75, [32, 45]);
    // Awakened only lengthens the middle: a special's start and its end each keep the recorded ticks.
    const start = {
      teleport: clipTicks(cues, 'teleport')[0],
      pull: clipTicks(cues, 'appear')[0],
      end: special === 'souls' ? clipTicks(cues, 'fade')[0] : (clipTicks(cues, 'screechBlast').at(-1) ?? 0),
    }[from];
    const shown = bossFrames(cues, start + frames.length);
    // Nobody steps on the seeds here, and failed ones have their own ending (`AWAKENED_FAILED_SEEDS_FRAMES`).
    if (special === 'seeds' && from === 'end') return;
    for (const [index, recorded] of frames.entries()) {
      const ours = shown[start + index];
      if (recorded?.[1] === 0) {
        // Sent with a delay: frame 0 is not drawn yet, and the pose under it, the chant, shows.
        expect(ours?.[0], `tick ${index}`).toBe(C.WHISPERER_SPECIAL_SEQS.soulChant);
        continue;
      }
      expect(ours?.[0] ?? null, `tick ${index}`).toBe(recorded?.[0] ?? null);
      if (ours && recorded) expect(Math.abs(ours[1] - recorded[1]), `tick ${index}`).toBeLessThanOrEqual(3);
    }
  });

  it('stands where she and the player stood', () => {
    expect([C.WHISPERER_TILE, C.START_TILE, C.SCREECH_TILE]).toEqual([
      CAPTURE_TILES.boss,
      CAPTURE_TILES.start,
      CAPTURE_TILES.screech,
    ]);
  });

  it('opens, and spaces its volleys, as recorded', () => {
    expect(CAPTURE_VOLLEYS[0].tick).toBe(C.FIRST_VOLLEY_DELAY_TICKS);
    for (let i = 1; i < CAPTURE_VOLLEYS.length; i++) {
      const [before, volley] = [CAPTURE_VOLLEYS[i - 1], CAPTURE_VOLLEYS[i]];
      if (before.specials !== volley.specials) continue;
      // The regular fight quickens after two specials, Awakened after five.
      expect(volley.tick - before.tick).toBe(
        volley.specials >= 2 ? C.LATE_VOLLEY_INTERVAL_TICKS : C.VOLLEY_INTERVAL_TICKS,
      );
    }
    const fired = cuesOf('opening', 20).filter(({ cue }) => cue.projectiles.length > 0);
    expect(fired[0].tick).toBe(CAPTURE_VOLLEYS[0].tick);
  });

  it('raises, lashes and splashes its tentacles on the recorded ticks and cycles', () => {
    const lastShot = CAPTURE_VOLLEY_SHOTS - 1;
    expect(CAPTURE_TENTACLE_RISES).toEqual(CAPTURE_VOLLEYS.map(({ tick }) => tick + lastShot + C.TENTACLE_DELAY_TICKS));
    expect([C.TENTACLE_HIT_TICKS, C.TENTACLE_LIFE_TICKS]).toEqual([
      CAPTURE_TENTACLE.hitTicks,
      CAPTURE_TENTACLE.despawnTicks,
    ]);
    const wave = cuesOf('opening', 18).find(({ cue }) =>
      cue.graphics.some(({ spotAnimId }) => spotAnimId === C.WHISPERER_SPOTANIMS.tentacleRise),
    );
    // Two shots more than the regular volley, two ticks later.
    expect(wave?.tick).toBe(CAPTURE_TENTACLE_RISES[0] + 2);
    const delays = (ids: readonly number[]) => [
      ...new Set(wave?.cue.graphics.filter(({ spotAnimId }) => ids.includes(spotAnimId)).map((g) => g.delayCycles)),
    ];
    expect(delays([C.WHISPERER_SPOTANIMS.tentacleLash])).toEqual([CAPTURE_TENTACLE.lashDelayCycles]);
    expect(delays(C.TENTACLE_SPLASHES)).toEqual(CAPTURE_TENTACLE.splashDelayCycles);
  });

  it('holds a tentacle in the last frame of its lash until it is gone', () => {
    const tentacle = WHISPERER_RENDER_CONFIG.preloadNpcTypes?.find(
      ({ npcTypeId }) => npcTypeId === WHISPERER_TENTACLE_NPC_ID,
    );
    expect(tentacle?.loopingAttackClips).toEqual(['lash']);
  });

  it('times each special and its bind as recorded', () => {
    for (const kind of ['seeds', 'screech', 'souls'] as const) {
      const { teleport, pulse, end, bind } = CAPTURE_SPECIALS[kind];
      expect(pulse - teleport, kind).toBe(C.SPECIAL_ACTIVATION_TICKS[kind]);
      expect(bind - end, kind).toBe(C.SPECIAL_END_TICKS[kind].bind);
    }
    const { screech, souls } = CAPTURE_SPECIALS;
    expect(screech.nextVolley - screech.bind).toBe(C.BIND_NEXT_VOLLEY_TICKS);
    expect(souls.nextVolley - souls.bind).toBe(C.BIND_NEXT_VOLLEY_TICKS);
    expect(souls.end - souls.chantEnd).toBe(C.SOULS_PAYOUT_TICKS);

    const cues = cuesOf('screech', 60);
    const [teleport] = clipTicks(cues, 'teleport');
    const blasts = clipTicks(cues, 'screechBlast').map((tick) => tick - teleport);
    expect(blasts.slice(0, 3)).toEqual(screech.blasts.map((tick) => tick - screech.teleport));
  });

  it('crosses a tick after the click, and enrages on the recorded ticks', () => {
    for (const [click, crossed] of CAPTURE_CROSSINGS) expect(crossed - click).toBe(C.CROSSING_TICKS);
    const { heal, pull, firstShot } = CAPTURE_ENRAGE;
    expect([C.ENRAGE_PULL_TICKS, C.ENRAGE_FIRST_SHOT_TICKS]).toEqual([pull - heal, firstShot - heal]);
    const shots = cuesOf('enrage', 16).filter(({ cue }) => cue.projectiles.length > 0);
    expect(shots[1].tick - shots[0].tick).toBe(CAPTURE_ENRAGE.shotEvery);
  });

  it('has the recorded light seeds as one of its patterns', () => {
    const key = (tiles: readonly Coordinate[]) => tiles.map(String).sort().join(' ');
    const patterns = SEED_PATTERNS.map((seeds) => key(seeds.filter(({ light }) => light).map(({ tile }) => tile)));
    expect(patterns).toContain(key(CAPTURE_LIGHT_SEEDS));
  });

  it('runs the screech over the water at the recorded pace', () => {
    const blast = cuesOf('screech', 40).find(({ cue }) =>
      cue.animations.some(({ clipId }) => clipId === 'screechBlast'),
    );
    const wave = new Map(
      blast?.cue.graphics.flatMap(({ spotAnimId, target, delayCycles }) =>
        spotAnimId === C.SPECIAL_SPOTANIMS.screechWave && target.kind === 'tile'
          ? [[String(target.position), delayCycles] as const]
          : [],
      ),
    );
    for (const { tile, delay } of CAPTURE_WAVE_DELAYS) {
      // A standing column and the cover behind it stay dry.
      if (wave.has(String(tile))) expect(wave.get(String(tile)), String(tile)).toBe(delay);
    }
    expect(wave.get('32,21')).toBe(5);
    expect(wave.get('32,40')).toBe(56);
  });
});

describe('recorded facts of the Awakened fight', () => {
  it('quickens its volleys after the fifth special and mixes them as recorded', () => {
    const letters = (specials: number, first: 'range' | 'magic') =>
      volleyStyles(volleyPattern(specials), first)
        .map((style) => (style === 'range' ? 'R' : 'M'))
        .join('');
    for (const { specials, ticks, styles } of AWAKENED_VOLLEYS) {
      const interval = specials >= C.LATE_VOLLEY_SPECIALS ? C.LATE_VOLLEY_INTERVAL_TICKS : C.VOLLEY_INTERVAL_TICKS;
      for (let i = 1; i < ticks.length; i++) expect(ticks[i] - ticks[i - 1], `${specials} specials`).toBe(interval);
      for (const mix of styles) expect([letters(specials, 'range'), letters(specials, 'magic')]).toContain(mix);
    }
    const cues = cuesOf('opening', 18);
    const shots = cues.filter(({ cue }) => cue.projectiles.length > 0).map(({ tick }) => tick);
    const wave = cues.find(({ cue }) =>
      cue.graphics.some(({ spotAnimId }) => spotAnimId === C.WHISPERER_SPOTANIMS.tentacleRise),
    );
    expect(wave?.tick).toBe(shots[0] + AWAKENED_TENTACLE_RISE);
  });

  const expectFrames = (
    cues: ReturnType<typeof cuesOf>,
    start: number,
    frames: readonly (readonly [number, number] | null)[],
  ) => {
    const shown = bossFrames(cues, start + frames.length);
    for (const [index, recorded] of frames.entries()) {
      const ours = shown[start + index];
      expect(ours?.[0] ?? null, `tick ${index}`).toBe(recorded?.[0] ?? null);
      if (ours && recorded) expect(Math.abs(ours[1] - recorded[1]), `tick ${index}`).toBeLessThanOrEqual(3);
    }
  };

  it('shows her recorded clips through failed seeds, every volley mix and the enrage', () => {
    const seeds = cuesOf('seeds', 75, [32, 45]);
    expectFrames(seeds, clipTicks(seeds, 'screechBlast')[0], AWAKENED_FAILED_SEEDS_FRAMES);
    const enrage = cuesOf('enrage', 40, [32, 45]);
    expectFrames(enrage, clipTicks(enrage, 'appear')[0], AWAKENED_ENRAGE_FRAMES);
    // The clips of a volley by its mix: A on the even shots, B on the odd.
    for (const [mix, frames] of Object.entries(AWAKENED_VOLLEY_FRAMES)) {
      const clips = [...mix].map(
        (style, index) => `${style === 'M' ? 'magic' : 'ranged'}${index % 2 === 0 ? 'A' : 'B'}`,
      );
      const cues = clips.map((clipId, tick) => ({
        tick,
        cue: {
          type: ENCOUNTER_VISUAL_EVENT,
          animations: [{ actorId: WHISPERER_ID, clipId, delayCycles: 0 }],
          projectiles: [],
          graphics: [],
        } as unknown as EncounterVisualEvent,
      }));
      expectFrames(cues, 0, frames);
    }
    const volley = cuesOf('opening', 14);
    const shown = volley.flatMap(({ cue }) => (cue.projectiles.length > 0 ? cue.animations : []));
    expect(shown.map(({ clipId }) => clipId.at(-1))).toEqual(['A', 'B', 'A', 'B', 'A']);
  });

  it('stands three tentacles abreast on two sides, each lashing down its own lane', () => {
    for (const [index, { player, tentacles, lanes }] of AWAKENED_ROWS.entries()) {
      const spots = rowSpots(player, index === 0);
      for (const [x, y, angle] of tentacles) {
        const spot = spots.find(({ center }) => String(center) === String([x, y]));
        expect(Math.abs((spot?.facing ?? -9) - angle), `${x},${y}`).toBeLessThanOrEqual(1);
      }
      expect(new Set(spots.map(({ path }) => String(path.at(-1))))).toEqual(new Set(lanes.map(String)));
    }
  });

  it('times each special and its bind as recorded', () => {
    for (const special of AWAKENED_SPECIALS) {
      const { kind, teleport, pulse, end, bind } = special;
      expect(pulse - teleport, kind).toBe(C.SPECIAL_ACTIVATION_TICKS[kind]);
      const failed = kind === 'seeds' && special.seedsLeft > 0;
      expect(bind - end, kind).toBe(failed ? C.SEEDS_FAIL_END_TICKS.bind : C.SPECIAL_END_TICKS[kind].bind);
      if (failed) expect(end - pulse).toBe(C.SEEDS_TICKS);
      if (kind === 'souls') {
        // From the message, a tick after the teleport.
        expect(special.chantEnd - teleport - 1).toBe(C.SOULS_TICKS);
        expect(end - special.chantEnd).toBe(C.SOULS_PAYOUT_TICKS);
      }
    }
    for (const kind of ['screech', 'souls', 'seeds'] as const) {
      // Seed 1 deals fourteen light seeds, as recorded.
      const cues = cuesOf(kind, 75, undefined, 1);
      const [teleport] = clipTicks(cues, 'teleport');
      const recorded = AWAKENED_SPECIALS.find((special) => special.kind === kind);
      if (!recorded) throw new Error(kind);
      if (recorded.kind === 'screech') {
        expect(clipTicks(cues, 'screechBlast').map((tick) => tick - teleport)).toEqual(
          recorded.blasts.map((tick) => tick - recorded.teleport),
        );
      }
      const bound = cues.find(({ cue }) =>
        cue.projectiles.some(({ spotAnimId }) => spotAnimId === C.SPECIAL_SPOTANIMS.bind),
      );
      expect((bound?.tick ?? 0) - teleport, kind).toBe(recorded.bind - recorded.teleport);
    }
  });

  it('chases and resumes after a freeze as recorded', () => {
    expect([C.BIND_LAND_TICKS, C.CHASE_DELAY_TICKS]).toEqual([AWAKENED_BINDS.land, AWAKENED_BINDS.chase]);
    for (const [freeze, volley] of AWAKENED_BINDS.freezes) {
      expect(volley - freeze).toBe(C.FREEZE_NEXT_VOLLEY_TICKS);
      const encounter = new RisingWhisperer(7);
      const engine = new SimulationEngine({
        encounter,
        mechanics: { infiniteHealth: true, [WHISPERER_START_PHASE_KEY]: 'screech' },
      });
      // A freeze cast on one tick holds her from the next (`postHitEffects`).
      let freezeTick = Number.POSITIVE_INFINITY;
      const act = encounter.processNpcTick.bind(encounter);
      encounter.processNpcTick = (actor, ctx, mechanics) => {
        if (actor.id === WHISPERER_ID && ctx.tick > freezeTick) {
          actor.debuffs = { ...actor.debuffs, boundFromTick: freezeTick + 1, boundUntilTick: freezeTick + 33 };
        }
        return act(actor, ctx, mechanics);
      };
      const boss = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
      const step = (walk: Coordinate = [32, 40]) => {
        engine.advanceTick(walk);
        return engine
          .getLastTickEvents()
          .filter(isEncounterVisualEvent)
          .flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
      };
      let bound = false;
      playUntil(
        "the bind's cast",
        () => bound,
        () => {
          bound = step().includes(C.SPECIAL_SPOTANIMS.bind);
        },
      );
      const cast = engine.getState().currentTick;
      freezeTick = cast + freeze;
      let moved: number | null = null;
      let fired: number | null = null;
      const stand = boss()?.position.join();
      playUntil(
        'her next volley',
        () => fired !== null,
        () => {
          const shot = step();
          const { currentTick } = engine.getState();
          if (moved === null && boss()?.position.join() !== stand) moved = currentTick - cast;
          if (shot.some((id) => id === C.WHISPERER_SPOTANIMS.ranged || id === C.WHISPERER_SPOTANIMS.magic)) {
            fired = currentTick - cast;
          }
        },
      );
      expect([moved, fired]).toEqual([AWAKENED_BINDS.chase, volley]);
    }
  });

  it('is held by a real Ice Barrage cast on her chase, which frees the player and sets her next volley as recorded', () => {
    for (const [freeze, volley] of AWAKENED_BINDS.freezes) {
      const engine = new SimulationEngine({
        encounter: new RisingWhisperer(7),
        mechanics: { infiniteHealth: true, [WHISPERER_START_PHASE_KEY]: 'screech' },
        startPos: [32, 32],
        combatSeed: freeze,
      });
      engine.setCombatSupplies({
        ...engine.getCombatSupplies(),
        spellbook: 'ancient',
        runePouch: { kind: 'divine', slots: [{ id: RUNE.water }, { id: RUNE.blood }, { id: RUNE.death }, null] },
      });
      const tick = () => engine.getState().currentTick;
      const spots = () =>
        engine
          .getLastTickEvents()
          .filter(isEncounterVisualEvent)
          .flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
      const stay = () => engine.advanceTick(engine.getState().playerPosition);
      const boss = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
      playUntil("the bind's cast", () => spots().includes(C.SPECIAL_SPOTANIMS.bind), stay);
      const cast = tick();
      for (let i = 1; i < freeze; i++) stay();
      engine.applyAction({ type: 'manualCast', targetId: WHISPERER_ID, spellName: 'Ice Barrage' });
      stay();
      expect(engine.getLastTickEvents()).toContainEqual(
        expect.objectContaining({ type: 'attack_started', sourceId: 'player', spellId: 'Ice Barrage' }),
      );
      const held = { boss: boss()?.position, player: engine.getState().playerPosition };
      // Let go as her turn finds her frozen, from the tick after it.
      engine.setAttackTarget(null);
      engine.advanceTick([32, 44]);
      engine.advanceTick([32, 44]);
      expect(engine.getState().playerPosition, 'the bind is gone').not.toEqual(held.player);
      const shot = () =>
        spots().some((id) => id === C.WHISPERER_SPOTANIMS.ranged || id === C.WHISPERER_SPOTANIMS.magic);
      playUntil('her next volley', shot, () => engine.advanceTick([32, 44]));
      expect(tick() - cast).toBe(volley);
      expect(volley - freeze).toBe(6);
      expect(boss()?.position, 'the chase is over').toEqual(held.boss);
    }
  });

  it('is not held by an Ice Barrage from before she sets out, and is by the next one', () => {
    // 3299: her binds of 15801 (frozen 1 tick after the cast) and 15943 (2 after), each time off on the third tick.
    for (const [early, late, steps, volley] of [
      [1, 6, [3, 4, 5, 6], 12],
      [2, 7, [3, 4, 5, 6, 7], 13],
    ] as const) {
      const engine = new SimulationEngine({
        encounter: new RisingWhisperer(7),
        mechanics: { infiniteHealth: true, [WHISPERER_START_PHASE_KEY]: 'screech' },
        startPos: [32, 32],
        // Both casts land: only the later one, on her way, always does.
        combatSeed: 1,
      });
      engine.setCombatSupplies({
        ...engine.getCombatSupplies(),
        spellbook: 'ancient',
        runePouch: { kind: 'divine', slots: [{ id: RUNE.water }, { id: RUNE.blood }, { id: RUNE.death }, null] },
      });
      const fired = () =>
        engine
          .getLastTickEvents()
          .filter(isEncounterVisualEvent)
          .flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
      const boss = () => engine.getState().npcs.find(({ id }) => id === WHISPERER_ID);
      const stay = () => engine.advanceTick(engine.getState().playerPosition);
      playUntil("the bind's cast", () => fired().includes(C.SPECIAL_SPOTANIMS.bind), stay);
      const moved: number[] = [];
      let shot = 0;
      for (let tick = 1; tick <= 20 && shot === 0; tick++) {
        if (tick === early || tick === late) {
          engine.applyAction({ type: 'manualCast', targetId: WHISPERER_ID, spellName: 'Ice Barrage' });
        }
        const from = String(boss()?.position);
        stay();
        if (String(boss()?.position) !== from) moved.push(tick);
        if (fired().some((id) => id === C.WHISPERER_SPOTANIMS.ranged || id === C.WHISPERER_SPOTANIMS.magic))
          shot = tick;
      }
      expect([moved, shot]).toEqual([steps, volley]);
    }
  });

  it('keeps her souls, seeds and their damage as recorded', () => {
    const sorted = (tiles: readonly Coordinate[]) => tiles.map(String).sort();
    expect(sorted(C.SOUL_TILES)).toEqual(sorted(AWAKENED_SOUL_TILES));
    for (const damage of AWAKENED_SOULS_DAMAGE) {
      expect(damage).toBeGreaterThanOrEqual(C.SOULS_FAIL_DAMAGE[0]);
      expect(damage).toBeLessThanOrEqual(C.SOULS_FAIL_DAMAGE[1]);
    }
    expect([C.LEECH_DAMAGE, C.SEEDS_FAIL_HIT_TICKS]).toEqual([AWAKENED_LEECH.damage, AWAKENED_LEECH.hitTicks]);
    const patterns = SEED_PATTERNS.map((seeds) =>
      [true, false].map((lit) => sorted(seeds.filter(({ light }) => light === lit).map(({ tile }) => tile))),
    );
    for (const { light, dark } of AWAKENED_SEEDS) expect(patterns).toContainEqual([sorted(light), sorted(dark)]);
  });

  it('closes the fragment, heals and drains prayer as recorded', () => {
    expect(AWAKENED_SCREECH_CLOSES.every((ticks) => ticks === C.SCREECH_FRAGMENT_CLOSES_TICKS)).toBe(true);
    expect(C.ENRAGE_PULL_TICKS).toBe(AWAKENED_ENRAGE.pull - AWAKENED_ENRAGE.heal);
    for (const points of AWAKENED_SOULS_PRAYER) expect(points - C.SOULS_FAIL_PRAYER).toBeLessThanOrEqual(1);
  });

  it('fires through the enrage on the recorded ticks', () => {
    const cues = cuesOf('enrage', 30);
    const shots = cues.filter(({ cue }) => cue.projectiles.length > 0);
    const waves = cues.filter(({ cue }) =>
      cue.graphics.some(({ spotAnimId }) => spotAnimId === C.WHISPERER_SPOTANIMS.tentacleRise),
    );
    expect(shots[1].tick - shots[0].tick).toBe(AWAKENED_ENRAGE.shotEvery);
    expect(waves[0].tick - shots[0].tick).toBe(AWAKENED_ENRAGE.firstWave - AWAKENED_ENRAGE.firstShot);
    expect(waves[1].tick - waves[0].tick).toBe(AWAKENED_ENRAGE.waveEvery);
  });
});
