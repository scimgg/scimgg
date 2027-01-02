import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deriveVictoryStats } from '../../../components/VictoryModalStats';
import { isNpcTargetable, type NpcActor } from '../../../core/actors/NpcActor';
import { chebyshevDistanceToRect } from '../../../core/combat/chebyshevDistance';
import { JUSTICIAR_SET } from '../../../core/combat/wornDamageReduction';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  isWalkableTile,
  setArenaConfig,
  setResolvedArenaConfig,
} from '../../../core/constants';
import { chebyshevDistance } from '../../../core/coordinates';
import type { EncounterPlayerAttackContext, EncounterPlayerAttackStartedInfo } from '../../../core/encounters/types';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { isCoreEvent } from '../../../core/events/types';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { createThrallActor } from '../../../core/thralls/thrall';
import { THRALL_VARIANTS } from '../../../core/thralls/thrallData';
import { createVerzikNpc, footprintDistance } from '../../../npcs/verzik/actors';
import { createVerzikNylocas, isVerzikNylocas } from '../../../npcs/verzik/nylocas';
import { GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS } from '../../../render/effects/spotAnimRenderPolicy';
import { UIOverlayRenderer } from '../../../render/overlay/UIOverlayRenderer';
import { CollisionFlag } from '../../../rs/collision/CollisionFlag';
import { createCollisionMap } from '../../../rs/collision/WalkabilityAnalyzer';
import { enqueueEnginePendingHit } from '../../../test/helpers/pendingHits';
import { createEmptyStats } from '../../../types/equipmentStats';
import { createStatsFromBaseLevels } from '../../../types/playerState';
import { type Coordinate, type MechanicsConfig, PrayerType } from '../../../types/simulation';
import { encounterCountsDownFightStart, encounterOpeningLabel } from '../../modules';
import { RAID_SCALE_KEY } from '../../raidScale';
import { createSimulationEngineFromRunConfig } from '../../simulationEngineFactory';
import { refineVerzikArena, VERZIK_ROOM } from '../arena';
import type { VerzikPracticePhase } from '../commands';
import {
  VERZIK_ACTOR_ID,
  VERZIK_DEATH_FORM_NPC_ID,
  VERZIK_DEATH_SOUND_EVENT,
  VERZIK_IMPACT_AUDIO_EVENT,
  VERZIK_NPC_HIT_AUDIO_EVENT,
  VERZIK_NYLOCAS,
  VERZIK_PHASE_THREE_ID,
  VERZIK_TORNADO_ID,
} from '../constants';
import { SPECIALS } from '../hazards';
import { VERZIK_RENDER_CONFIG } from '../renderConfig';
import {
  VERZIK_CONTROLS,
  VERZIK_P3_SPECIALS_KEY,
  VERZIK_PHASE_JUMPS,
  VERZIK_PURPLE_NYLOCAS_KEY,
  VERZIK_START_KEY,
  VERZIK_TARGETS_USER_KEY,
  VERZIK_WEBS_HP_KEY,
  VerzikEncounter,
} from '../VerzikEncounter';
import {
  ATHANATOS_BLOWPIPE_CAPTURE,
  ATHANATOS_DIRECT_HIT,
  ATHANATOS_HEAL_CAPTURE,
  ATHANATOS_POISON_CAPTURE,
  ATHANATOS_WALK_UNDER_CAPTURE,
  MATOMENOS_CAPTURE,
  MATOMENOS_HEALING_WINDOW,
  MATOMENOS_KILL,
  MATOMENOS_LOW_HP_CAPTURE,
  MATOMENOS_MOVING_ABSORPTION,
  MATOMENOS_PHASE_END,
  MATOMENOS_THRESHOLD_CAPTURE,
  NYLO_DIRECT_KILL,
  NYLO_FUSE_CAPTURE,
  NYLO_KILL_AFTER_LAST_STEP,
  NYLO_NORTH_SPAWN,
  NYLO_PURSUIT_CAPTURE,
  NYLO_TWO_TILE_HIT,
  PHASE_THREE_NYLO_LATE_FUSE,
  SOLO_NYLO_DIAGONAL_CONTACT,
  SOLO_NYLO_EARLY_CONTACT,
  SOLO_PURPLE_OPENER,
  SOLO_PURPLE_REPEAT,
  SOLO_PURPLE_REPEAT_WITH_URN_SKIP,
  SOLO_TORNADO_OUTER_SPAWN,
  TORNADO_PURSUIT_CAPTURE,
} from './fixtures/verzikAddCapture';
import { VERZIK_AUDIO_CAPTURE, VERZIK_GREEN_HIT_AUDIO, VERZIK_NPC_HIT_AUDIO } from './fixtures/verzikAudioCapture';
import {
  VERZIK_BOUNCE_CAPTURE,
  VERZIK_UNDERNEATH_STOMP_CAPTURE,
  VERZIK_WEST_BOUNCE_CAPTURE,
} from './fixtures/verzikBounceCapture';
import {
  BLOOD_IMPACT_GRAPHIC,
  BLOOD_IMPACTS,
  BLOOD_SPLASH_CAPTURE,
  ENRAGE_AFTER_WEB_SPIN,
  ENRAGE_ON_WEB_RECOVERY,
  GREEN_BALL_LETHAL,
  PHASE_THREE_CLOSE_RANGED,
  PHASE_THREE_DEATH_MORPH,
  PHASE_THREE_FLIGHT_AFTER_DEATH,
  PHASE_THREE_IMPACT_GRAPHICS,
  PHASE_THREE_LATE_PRAYER,
  PHASE_THREE_PROJECTILE_STREAKS,
  PHASE_THREE_SOLE_SURVIVOR_RANGED,
  PHASE_THREE_TIMELY_PRAYERS,
  PHASE_THREE_TRANSITION_RESTORE,
  PHASE_THREE_WEB_ANCHOR_MORPH,
  PHASE_TWO_PARTY_URN,
  PHASE_TWO_SCYTHE_WALK,
  PURPLE_IMPACT,
  SOLO_GREEN_REDEMPTION,
  SOLO_LIGHTNING_AFTER_MISSED_MARK,
  SOLO_LIGHTNING_DAMAGE,
  SOLO_LONG_URN_DODGE,
  SOLO_POST_RED_LIGHTNING_ROTATION,
  WEB_ATTACK_OPENING_CAPTURE,
  WEB_BREAK_RELEASE,
  WEB_DEATH_VOLLEY,
  WEB_LAST_TICK_ENTRY,
  WEB_OPENINGS,
  WEB_OVERLAP_CAPTURE,
  WEB_PARTIAL_BREAK,
  WEB_PUSH_CAPTURES,
  WEB_SNAP_AFTER_DEFEAT,
  WEB_SPIN_FINAL_VOLLEY,
  WEB_STEP_OFF_ON_LANDING,
  WEB_WALK_CAPTURE,
  YELLOW_ATTACK_OPENING,
  YELLOW_BLAST_HIT,
  YELLOW_DAMAGE_WINDOW,
  YELLOW_TORNADO_CONTACT,
} from './fixtures/verzikProjectileCapture';
import { replayPartyUrnbombs } from './partyReplay';

const BOSS = VERZIK_PHASE_THREE_ID;
const SIDE: Coordinate = [32, 22];
const CAPTURES = {
  // B, 20261206-180327-Verzik-Vitur_1.jsonl: active t205, magic t211, add t239.
  opening: { first: 6, firstNylo: 34 },
  // B:t278–318, t346–367 and E, 20261207-183752-Verzik-Vitur_4.jsonl, t497–505.
  specials: { webHold: 40, yellowImpact: 14, yellowHold: 21, greenImpact: 8 },
  // B:t358 and t374–376. The captured player had 99 HP at contact.
  tornado: { hit: 49, heal: 147, respawn: 16, respawnFirstStep: 2 },
};

let priorArena = getArenaConfig();
let priorFallback = getArenaAllowUnboundedFallback();
/** The room's fight floor, open throughout: the real room's edges without its interior collision. */
function installRoomArena(): void {
  const { minX, maxX, minY, maxY } = VERZIK_ROOM;
  const walkableTiles = new Set<string>();
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) walkableTiles.add(`${x},${y}`);
  }
  setResolvedArenaConfig('verzik', {
    bounds: { minX, maxX, minY, maxY, width: maxX - minX + 1, height: maxY - minY + 1 },
    walkableTiles,
    collisionMap: null,
  });
}
beforeEach(() => {
  priorArena = getArenaConfig();
  priorFallback = getArenaAllowUnboundedFallback();
  clearResolvedArenaConfigs();
  installRoomArena();
});
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(priorArena, priorFallback);
});

function setup(
  options: { start?: string; tile?: Coordinate; mechanics?: Partial<MechanicsConfig>; roll?: () => number } = {},
) {
  return new SimulationEngine({
    encounter: new VerzikEncounter(),
    enableIntro: false,
    startPos: options.tile ?? SIDE,
    combatRandom: options.roll ?? (() => 0.4),
    mechanics: { [VERZIK_START_KEY]: options.start ?? 'phase-three', ...options.mechanics },
  });
}

/**
 * Marks Verzik's Phase 3 opener as already made, so her next windup is a later attack with the melee
 * option, from the geometry the test sets up (the opener has none).
 */
function spendOpener(engine: SimulationEngine): SimulationEngine {
  engine['worldState'].getNpc(VERZIK_PHASE_THREE_ID)!.combat.lastAttackTick = 0;
  return engine;
}

function advance(engine: SimulationEngine, tick: number, tile?: Coordinate): void {
  while (engine.currentTick < tick) {
    const next = engine.currentTick + 1;
    engine.advanceTick(tile ?? engine.playerPosition);
    expect(engine.currentTick).toBe(next);
  }
}

function cue(engine: SimulationEngine) {
  return engine.getLastTickEvents().filter(isEncounterVisualEvent);
}

/** The first tick from `from` on which Verzik's Phase 3 form starts a clip, and the clip. */
function firstBossClip(engine: SimulationEngine, from: number, last = from + 20) {
  for (let tick = from; tick <= last; tick++) {
    advance(engine, tick);
    const clip = cue(engine)
      .flatMap(({ animations }) => animations)
      .find(({ actorId }) => actorId === BOSS);
    if (clip) return { tick, clipId: clip.clipId };
  }
  return expect.fail('Expected a Verzik cue');
}

function approachWebSpin(engine: SimulationEngine): number {
  for (let tick = 1; tick <= 100; tick++) {
    advance(engine, tick);
    if (cue(engine).some(({ animations }) => animations.some(({ clipId }) => clipId === 'web'))) return tick;
  }
  return expect.fail('Expected Verzik to start the web spin');
}

describe('Verzik mistake tracker', () => {
  const MESSAGES = {
    bomb: "I'm eating cabbages!",
    bounce: 'Bye!',
    tornado: "I'm healing Verzik!",
    web: 'I was stuck in a web!',
    meleeTanked: "I'm PKing my team!",
    meleeChanced: 'Was I lucky?',
  } as const;
  /** This tick's tracker lines, one entry per overhead. */
  const said = (engine: SimulationEngine) =>
    engine
      .getLastTickEvents()
      .flatMap((event) =>
        isCoreEvent(event, 'overhead_text') && event.overheadTextPlugin === 'tobMistakes' ? [event.overheadText] : [],
      );
  type TickRecord = { tick: number; said: string[]; hits: string[]; bounces: number; styles: string[] };
  /** Runs to `last`, recording each tick's tracker lines, hits applied to the player and 1157 knockbacks. */
  const record = (engine: SimulationEngine, last: number, walk?: (tick: number) => Coordinate | undefined) => {
    const ticks: TickRecord[] = [];
    while (engine.currentTick < last) {
      const tick = engine.currentTick + 1;
      const before = engine.getDamageHistory().length;
      advance(engine, tick, walk?.(tick));
      ticks.push({
        tick,
        said: said(engine),
        hits: engine
          .getDamageHistory()
          .slice(before)
          .filter(({ targetId }) => targetId === 'player')
          .map(({ source }) => source),
        bounces: engine
          .getLastTickEvents()
          .filter((event) => isCoreEvent(event, 'player_forced_move') && event.sequenceId === 1157).length,
        styles: cue(engine)
          .flatMap(({ animations }) => animations)
          .filter(({ actorId }) => actorId === BOSS || actorId === VERZIK_ACTOR_ID)
          .map(({ clipId }): string => clipId),
      });
    }
    return ticks;
  };
  const count = (values: readonly string[], value: string) => values.filter((entry) => entry === value).length;
  /** Every punishment tick has its line, once, and no line comes without one. */
  const expectSaidOnlyWhenPunished = (ticks: readonly TickRecord[]) => {
    for (const { tick, said: lines, hits, bounces } of ticks) {
      expect(count(lines, MESSAGES.bomb), `urn lines at ${tick}`).toBe(count(hits, 'Verzik urnbomb'));
      expect(count(lines, MESSAGES.tornado), `tornado lines at ${tick}`).toBe(count(hits, 'Verzik tornado'));
      expect(count(lines, MESSAGES.bounce), `bounce lines at ${tick}`).toBe(bounces);
    }
  };
  const linesOf = (ticks: readonly TickRecord[]) =>
    ticks.flatMap(({ tick, said: lines }) => lines.map((line) => [tick, line] as const));

  describe('urnbombs', () => {
    // Combat-only P2 from (35,26): a purple at t3 lands at +6 and the next urn, at t7, at +2. Both land on t9.
    const purpleThenUrn = (hp: number, mechanics: Partial<MechanicsConfig> = {}) => {
      const engine = setup({ start: 'phase-two-combat', tile: [35, 26], roll: () => 0.19, mechanics });
      const player = engine['worldState'].getPlayer()!;
      player.vitals.hp = player.stats.hitpoints.current = hp;
      return engine;
    };

    it('says nothing when a lethal purple in the same batch leaves the urn unapplied', () => {
      const engine = purpleThenUrn(10);
      const ticks = record(engine, 9);
      expect(ticks.at(-1)!.hits).toEqual(['Verzik purple projectile']);
      expect(engine['worldState'].getPlayer()!.alive).toBe(false);
      expect(linesOf(ticks)).toEqual([]);
      expectSaidOnlyWhenPunished(ticks);
    });

    it('says it once when a purple and an urn both land', () => {
      const engine = purpleThenUrn(99, { infiniteHealth: true });
      const ticks = record(engine, 10);
      expect(ticks.find(({ tick }) => tick === 9)!.hits).toEqual(['Verzik purple projectile', 'Verzik urnbomb']);
      expect(linesOf(ticks)).toEqual([[9, MESSAGES.bomb]]);
      expectSaidOnlyWhenPunished(ticks);
    });

    it('says it once for a lethal urn', () => {
      const engine = setup({ start: 'phase-two-combat', tile: [35, 26], roll: () => 0.9 });
      const player = engine['worldState'].getPlayer()!;
      player.vitals.hp = player.stats.hitpoints.current = 5;
      const ticks = record(engine, 5);
      expect(ticks.at(-1)!.hits).toEqual(['Verzik urnbomb']);
      expect(engine['worldState'].getPlayer()!.alive).toBe(false);
      expect(linesOf(ticks)).toEqual([[5, MESSAGES.bomb]]);
      expectSaidOnlyWhenPunished(ticks);
    });

    it.each([
      // Back onto the mark on the impact tick: the pre-move tile is the one beside it.
      {
        name: 'stepping onto the mark on impact',
        walk: (tick: number) => (tick === 4 ? [35, 25] : tick === 5 ? [35, 26] : undefined),
      },
      { name: 'standing beside the mark', walk: (tick: number) => (tick === 4 ? [35, 25] : undefined) },
    ] as const)('says nothing for $name', ({ walk }) => {
      const engine = setup({
        start: 'phase-two-combat',
        tile: [35, 26],
        roll: () => 0.9,
        mechanics: { infiniteHealth: true },
      });
      const ticks = record(engine, 6, (tick) => walk(tick) as Coordinate | undefined);
      expect(ticks.flatMap(({ hits }) => hits)).toEqual([]);
      expect(linesOf(ticks)).toEqual([]);
    });
  });

  describe('bounces', () => {
    it('says it once for a zero-damage bounce', () => {
      const engine = setup({ start: 'phase-two-combat', tile: [30, 25], roll: () => 0.99 });
      const ticks = record(engine, 5);
      expect(engine.getDamageHistory()).toEqual([
        expect.objectContaining({ tick: 4, source: 'Verzik bounce', effectiveDamage: 0 }),
      ]);
      expect(linesOf(ticks)).toEqual([[4, MESSAGES.bounce]]);
      expectSaidOnlyWhenPunished(ticks);
    });

    it('says nothing when Verzik dies before her bounce lands', () => {
      const engine = setup({ start: 'phase-two-combat', tile: [30, 25], roll: () => 0.99 });
      const ticks = record(engine, 3);
      expect(ticks.at(-1)!.styles).toEqual(['bounce']);
      engine.setBossHp(0);
      ticks.push(...record(engine, 6));
      expect(ticks.reduce((total, { bounces }) => total + bounces, 0)).toBe(0);
      expect(linesOf(ticks)).toEqual([]);
    });

    it.each([
      'enrage',
      'phase-three',
    ] as const)('says nothing when a jump to %s cancels a pending bounce and urn', (phase) => {
      const engine = setup({ start: 'phase-two-combat', tile: [30, 25], roll: () => 0.99 });
      const ticks = record(engine, 3);
      expect(ticks.at(-1)!.styles).toEqual(['bounce']);
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase });
      ticks.push(...record(engine, 6));
      expect(ticks.reduce((total, { bounces }) => total + bounces, 0)).toBe(0);
      expect(linesOf(ticks)).toEqual([]);
    });
  });

  describe('tornado', () => {
    const tornadoOnPlayer = (hp: number) => {
      const engine = setup({ start: 'enrage', tile: [32, 20], roll: () => 0.99 });
      const world = engine['worldState'];
      const player = world.getPlayer()!;
      player.vitals.hp = player.stats.hitpoints.current = hp;
      // Held off the player until the contact tick.
      world.getNpc(BOSS)!.combat.nextActionTick = 100;
      return { engine, tornado: world.getNpc(VERZIK_TORNADO_ID)! };
    };

    it('says nothing when a lethal yellow in the same batch leaves the tornado unapplied', () => {
      const { engine, tornado } = tornadoOnPlayer(5);
      const encounter = engine['encounter'] as VerzikEncounter;
      const ticks = record(engine, 1);
      encounter['yellow'] = { tiles: [[40, 30]], impactTick: 2, recoverTick: 23 };
      tornado.position = [32, 20];
      // The run ends with the player's death on tick 2.
      ticks.push(...record(engine, 2));
      expect(ticks.find(({ tick }) => tick === 2)!.hits).toEqual(['Verzik power blast']);
      expect(engine['worldState'].getPlayer()!.alive).toBe(false);
      expect(linesOf(ticks)).toEqual([]);
      expectSaidOnlyWhenPunished(ticks);
    });

    it('says it once for contact on the pre-move tile while stepping away', () => {
      const { engine, tornado } = tornadoOnPlayer(99);
      const ticks = record(engine, 1);
      tornado.position = [32, 20];
      ticks.push(...record(engine, 3, (tick) => (tick === 2 ? [34, 20] : undefined)));
      expect(engine.playerPosition).toEqual([34, 20]);
      expect(ticks.find(({ tick }) => tick === 2)!.hits).toEqual(['Verzik tornado']);
      expect(linesOf(ticks)).toEqual([[2, MESSAGES.tornado]]);
      expectSaidOnlyWhenPunished(ticks);
    });

    it('says nothing when the tornado reaches the tile the player has just left', () => {
      const { engine, tornado } = tornadoOnPlayer(99);
      const ticks = record(engine, 1);
      tornado.position = [32, 21];
      // The tornado steps onto (32,20) on tick 2 as the player runs off it.
      ticks.push(...record(engine, 4, (tick) => (tick === 2 ? [34, 20] : undefined)));
      expect(ticks.find(({ tick }) => tick === 2)).toBeDefined();
      expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik tornado')).toEqual([]);
      expect(linesOf(ticks)).toEqual([]);
    });

    it('speaks only on contact through the spawn, the contacts and the respawns', () => {
      const engine = setup({ start: 'enrage', tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => 0.5 });
      const ticks = record(engine, 60);
      const contacts = ticks.filter(({ hits }) => hits.includes('Verzik tornado')).map(({ tick }) => tick);
      expect(contacts.length).toBeGreaterThanOrEqual(2);
      expect(linesOf(ticks).filter(([, line]) => line === MESSAGES.tornado)).toEqual(
        contacts.map((tick) => [tick, MESSAGES.tornado]),
      );
      expectSaidOnlyWhenPunished(ticks);
    });
  });

  describe('Phase 3 melee reach', () => {
    const windup = CAPTURES.opening.first;
    const melee = [MESSAGES.meleeTanked, MESSAGES.meleeChanced] as const;
    const meleeLines = (ticks: readonly TickRecord[]) =>
      linesOf(ticks).filter(([, line]) => (melee as readonly string[]).includes(line));

    it('never melees a player who started her turn underneath, even when her step leaves them cardinal', () => {
      // tob-normal-mage-packet-data-1.txt t2603–2604: the player under Verzik at the start of her turn
      // is left cardinal by her step off, and she casts magic. A 0.25 draw steps her north off (32,23);
      // every draw after the step is the style roll under test, melee's 1/6 included.
      for (const styleRoll of [0, 0.05, 0.1, 0.15, 0.3, 0.6, 0.9]) {
        let boss: NpcActor | undefined;
        const engine = spendOpener(
          setup({ tile: [32, 23], roll: () => (boss && boss.position[1] !== 23 ? styleRoll : 0.25) }),
        );
        boss = engine['worldState'].getNpc(BOSS)!;
        const ticks = record(engine, windup);
        expect(boss.position, `roll ${styleRoll}`).toEqual([29, 24]);
        expect(footprintDistance(boss, [32, 23])).toBe(1);
        expect(ticks.at(-1)!.styles, `roll ${styleRoll}`).toHaveLength(1);
        expect(ticks.at(-1)!.styles, `roll ${styleRoll}`).not.toContain('melee');
        expect(meleeLines(ticks), `roll ${styleRoll}`).toEqual([]);
      }
    });

    it.each([
      { tile: [32, 20] as Coordinate, name: 'out of reach with her target on the player' },
    ])('says nothing $name', ({ tile }) => {
      for (const roll of [0, 0.1, 0.5, 0.9]) {
        const engine = spendOpener(setup({ tile, roll: () => roll }));
        expect(engine['worldState'].getNpc(BOSS)!.combat.targetId).toBe('player');
        const ticks = record(engine, windup);
        const boss = engine['worldState'].getNpc(BOSS)!;
        expect(footprintDistance(boss, tile)).toBeGreaterThan(1);
        expect(ticks.at(-1)!.styles).not.toContain('melee');
        expect(meleeLines(ticks)).toEqual([]);
      }
    });

    it('says nothing when the player is still diagonal after her step', () => {
      for (const roll of [0, 0.1, 0.9]) {
        const engine = spendOpener(setup({ tile: [28, 22], roll: () => roll }));
        const boss = engine['worldState'].getNpc(BOSS)!;
        // Held in place, so the windup finds the player diagonal to her corner.
        boss.debuffs = { boundUntilTick: 100 };
        const ticks = record(engine, windup);
        expect(boss.position).toEqual([29, 23]);
        expect(chebyshevDistance([28, 22], [29, 23])).toBe(1);
        expect(footprintDistance(boss, [28, 22])).toBe(2);
        expect(ticks.at(-1)!.styles).not.toContain('melee');
        expect(meleeLines(ticks)).toEqual([]);
      }
    });

    it('never melees on her first Phase 3 attack, on a fresh start or a jump, then can on the next', () => {
      // The Blert set: the first P3 attack after all 465 natural transitions is never melee (244 range,
      // 221 magic), although its target touched her footprint in 446 of them.
      for (const jump of [false, true]) {
        const engine = setup({ tile: [32, 22], roll: () => 0.05 });
        let first = windup;
        if (jump) {
          advance(engine, 2);
          engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' });
          first = 3 + windup;
        }
        const ticks = record(engine, first + 7);
        const boss = engine['worldState'].getNpc(BOSS)!;
        expect(footprintDistance(boss, [32, 22]), `jump ${jump}`).toBe(1);
        const at = (tick: number) => ticks.find((record) => record.tick === tick)!.styles;
        expect(at(first), `jump ${jump}`).toHaveLength(1);
        expect(at(first), `jump ${jump}`).not.toContain('melee');
        // Melee was not an option, so touching her was no mistake.
        expect(
          meleeLines(ticks).filter(([tick]) => tick === first),
          `jump ${jump}`,
        ).toEqual([]);
        expect(at(first + 7), `jump ${jump}`).toEqual(['melee']);
        expect(meleeLines(ticks).filter(([tick]) => tick === first + 7)).toEqual([[first + 7, MESSAGES.meleeTanked]]);
      }
    });

    it('never melees on the first attack after a natural Phase 2 kill, then can on the next', () => {
      const engine = setup({
        start: 'phase-two-combat',
        tile: SIDE,
        mechanics: { infiniteHealth: true },
        roll: () => 0.05,
      });
      advance(engine, 1, SIDE);
      engine.setBossHp(0);
      // The P2 defeat transitions to Phase 3 six ticks later.
      while (!engine['worldState'].getNpc(BOSS) && engine.currentTick < 12) {
        advance(engine, engine.currentTick + 1, SIDE);
      }
      expect(engine['worldState'].getNpc(BOSS)).toBeDefined();
      const first = engine['worldState'].getNpc(BOSS)!.spawnTick! + windup;
      const ticks = record(engine, first + 7, () => SIDE);
      const at = (tick: number) => ticks.find((record) => record.tick === tick)!.styles;
      expect(footprintDistance(engine['worldState'].getNpc(BOSS)!, SIDE)).toBe(1);
      expect(at(first)).toHaveLength(1);
      expect(at(first)).not.toContain('melee');
      expect(meleeLines(ticks).filter(([tick]) => tick === first)).toEqual([]);
      expect(at(first + 7)).toEqual(['melee']);
    });

    it.each([
      [0.1, 'melee', MESSAGES.meleeTanked],
      [0.9, 'range', MESSAGES.meleeChanced],
    ] as const)('says it for a cardinal windup after the opener with roll %s (%s)', (roll, style, line) => {
      const engine = setup({ tile: [32, 22], roll: () => roll });
      const ticks = record(engine, windup + 7);
      expect(ticks.at(-1)!.styles).toEqual([style]);
      expect(meleeLines(ticks)).toEqual([[windup + 7, line]]);
    });

    it('says it once after a diagonal approach ends cardinal', () => {
      for (const roll of [0.1, 0.9]) {
        const engine = setup({ tile: [28, 22], roll: () => roll });
        const ticks = record(engine, windup + 7);
        const boss = engine['worldState'].getNpc(BOSS)!;
        expect(footprintDistance(boss, [28, 22]), `roll ${roll}`).toBe(1);
        // The opener has no melee option, so the line comes with her next attack.
        expect(meleeLines(ticks)).toEqual([
          [windup + 7, ticks.at(-1)!.styles.includes('melee') ? MESSAGES.meleeTanked : MESSAGES.meleeChanced],
        ]);
      }
    });

    it.each([
      [0.4, 'melee'],
      [0.55, 'magic'],
    ] as const)('melees an eligible tank on half of enraged windups (draw %s gives %s)', (roll, style) => {
      // Blert.io, 250 Normal Mode recordings reaching Verzik, 50 per scale, archived 2026-12-18:
      // solo and duo enraged windups with an eligible tank melee 27/48 times.
      const engine = setup({ start: 'enrage', tile: [32, 22], mechanics: { infiniteHealth: true }, roll: () => roll });
      const boss = engine['worldState'].getNpc(BOSS)!;
      const first = boss.spawnTick! + 5;
      advance(engine, first);
      expect(cue(engine).flatMap(({ animations }) => animations.filter(({ actorId }) => actorId === BOSS))).toEqual([
        expect.objectContaining({ clipId: style }),
      ]);
    });

    describe('stepping out of reach', () => {
      // From (32,22), cardinal to her south edge, a step south leaves the player two tiles from her
      // footprint. She steps after them on her next turn, whatever the tick.
      const next = windup + 7;
      const stepOut = (stepTick: number, roll: number, lastTick = next) => {
        // Past the opener, so the first windup here could melee too.
        const engine = spendOpener(setup({ tile: [32, 22], roll: () => roll }));
        const ticks = record(engine, lastTick, (tick) => (tick === stepTick ? [32, 21] : undefined));
        expect(engine.playerPosition).toEqual([32, 21]);
        return { engine, ticks, attack: ticks.find(({ tick }) => tick === lastTick)! };
      };

      it.each([
        ['the first windup', windup],
        ['a later attack', next],
      ])('never melees a player who stepped two tiles clear the tick before %s', (_, attackTick) => {
        for (const roll of [0, 0.1, 0.16, 0.5, 0.9]) {
          const { engine, ticks, attack } = stepOut(attackTick - 1, roll, attackTick);
          const boss = engine['worldState'].getNpc(BOSS)!;
          // Her step on the windup tick closes the gap; the player, out of reach as her turn began, is not exposed.
          expect(chebyshevDistanceToRect(32, 21, ...boss.previousPosition, boss.size), `roll ${roll}`).toBe(2);
          expect(footprintDistance(boss, [32, 21]), `roll ${roll}`).toBe(1);
          expect(attack.styles, `roll ${roll}`).toHaveLength(1);
          expect(attack.styles, `roll ${roll}`).not.toContain('melee');
          expect(
            meleeLines(ticks).filter(([tick]) => tick === attackTick),
            `roll ${roll}`,
          ).toEqual([]);
        }
      });

      it.each([
        ['two ticks early, so her chase arrives first', next - 2],
        ['on the windup tick, after her check', next],
      ])('says it for a step %s', (_, stepTick) => {
        const { ticks, attack } = stepOut(stepTick, 0.9);
        expect(attack.styles).toEqual(['range']);
        expect(meleeLines(ticks).filter(([tick]) => tick === next)).toEqual([[next, MESSAGES.meleeChanced]]);
      });
    });
  });

  describe('webs', () => {
    const websOn = (tile: Coordinate, landTick = 1) => {
      const engine = setup({ tile, mechanics: { infiniteHealth: true } });
      const encounter = engine['encounter'] as VerzikEncounter;
      engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
      encounter['webFlights'] = [{ tile: [32, 20], landTick }];
      return engine;
    };

    it('says it once for a player who stays on a landing web', () => {
      const ticks = record(websOn([32, 20]), 8);
      expect(linesOf(ticks)).toEqual([[1, MESSAGES.web]]);
    });

    it('says it once for a player who walks onto an active web', () => {
      const ticks = record(websOn([33, 20]), 8, (tick) => (tick === 3 ? [32, 20] : undefined));
      expect(linesOf(ticks)).toEqual([[3, MESSAGES.web]]);
    });

    it('says nothing for a player who steps off as it lands', () => {
      const ticks = record(websOn([32, 20]), 8, (tick) => (tick === 1 ? [32, 22] : undefined));
      expect(linesOf(ticks)).toEqual([]);
    });

    it('says nothing for a player who runs across it', () => {
      const engine = websOn([33, 20]);
      if (!engine['worldState'].getPlayer()!.isRunEnabled) engine.applyAction({ type: 'runToggle' });
      // One running tick from (33,20) to (31,20) passes over the web on (32,20).
      const ticks = record(engine, 8, (tick) => (tick === 3 ? [31, 20] : undefined));
      expect(ticks.find(({ tick }) => tick === 3)).toBeDefined();
      expect(engine['worldState'].getPlayer()!.position).toEqual([31, 20]);
      expect(linesOf(ticks)).toEqual([]);
    });
  });

  describe('practice jumps', () => {
    it('clears the player’s line with a jump, and an invalid command leaves it', () => {
      const engine = setup({ start: 'phase-two-combat', tile: [30, 25], roll: () => 0.99 });
      const overlay = new UIOverlayRenderer();
      const showing = () => overlay['overheadTextState'].has('actor:player');
      const step = (tick: number) => {
        advance(engine, tick);
        overlay.update(tick, engine.getLastTickEvents());
      };
      for (let tick = 1; tick <= 4; tick++) step(tick);
      expect(said(engine)).toEqual([MESSAGES.bounce]);
      expect(showing()).toBe(true);
      // An unknown phase does not replace the fight.
      expect(
        engine.executeEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-four' } as never),
      ).toBe(false);
      overlay.update(4, engine.getLastTickEvents());
      expect(showing()).toBe(true);
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
      step(5);
      expect(engine.getLastTickEvents()).toContainEqual(
        expect.objectContaining({
          type: 'overhead_text',
          anchor: { kind: 'actor', actorId: 'player' },
          overheadText: '',
          durationCycles: 0,
        }),
      );
      expect(showing()).toBe(false);
    });
  });
});

describe('Verzik tank timing feedback', () => {
  const exposed: Coordinate = [32, 22];
  const underneath: Coordinate = [32, 23];
  const windup = CAPTURES.opening.first;
  const feedback = (engine: SimulationEngine) =>
    engine.getLastTickEvents().filter((event) => event.type === 'overhead_text' && 'overheadTextPlugin' in event);

  it.each([
    [0.1, "I'm PKing my team!"],
    [0.9, 'Was I lucky?'],
  ])('warns when the tank steps under on the windup tick with a combat roll of %s', (roll, overheadText) => {
    // After the opener, which has no melee option.
    const engine = setup({ tile: exposed, roll: () => roll });
    advance(engine, windup + 6);
    expect(feedback(engine)).toEqual([]);
    advance(engine, windup + 7, underneath);
    expect(engine.playerPosition).toEqual(underneath);
    expect(feedback(engine)).toEqual([
      expect.objectContaining({
        anchor: { kind: 'actor', actorId: 'player' },
        overheadText,
        overheadTextPlugin: 'tobMistakes',
      }),
    ]);
  });

  it('skips the message when the tank is under Verzik by windup', () => {
    const engine = spendOpener(setup({ tile: exposed, roll: () => 0.05 }));
    advance(engine, windup - 2);
    advance(engine, windup - 1, underneath);
    engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, windup);
    expect(feedback(engine)).toEqual([]);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('magic');
  });

  it.each([
    { tile: [28, 22] as Coordinate, roll: 0.1, style: 'magic' },
    { tile: [28, 22] as Coordinate, roll: 0.9, style: 'range' },
    { tile: [32, 20] as Coordinate, roll: 0.1, style: 'magic' },
    { tile: [32, 20] as Coordinate, roll: 0.9, style: 'range' },
  ])('uses $style and skips the warning outside cardinal reach at $tile', ({ tile, roll, style }) => {
    const engine = spendOpener(setup({ tile, roll: () => roll }));
    // She holds still: her step would bring the player into reach.
    engine['worldState'].getNpc(BOSS)!.combat.attackRange = 0;
    advance(engine, windup);
    expect(cue(engine)[0]?.animations[0].clipId).toBe(style);
    expect(feedback(engine)).toEqual([]);
  });
});

/** Readies Phase 3's next attack as `special`: four basics done, it next in the rotation. */
function prepareNextSpecial(engine: SimulationEngine, special: (typeof SPECIALS)[number]): void {
  const encounter = engine['encounter'] as VerzikEncounter;
  encounter['basics'] = 4;
  encounter['nextSpecial'] = SPECIALS.indexOf(special);
}

function beginWebSpin(engine: SimulationEngine, from: Coordinate = [29, 21], previousSpins = 0): number {
  const encounter = engine['encounter'] as VerzikEncounter;
  const boss = engine['worldState'].getNpc(BOSS)!;
  boss.position = from;
  prepareNextSpecial(engine, 'webs');
  encounter['webSpins'] = previousSpins;
  return approachWebSpin(engine);
}

/** A combat Nylocas of type `npcTypeId`, built as the encounter summons one. */
function nylocas(id: string, npcTypeId: number, position: Coordinate, tick: number) {
  const variant = VERZIK_NYLOCAS.find((candidate) => candidate.npcTypeId === npcTypeId);
  if (!variant) throw new Error(`No Verzik Nylocas ${npcTypeId}`);
  return createVerzikNylocas({ id, variant, position, tick, raidScale: 1 });
}

function queuePlayerHit(
  engine: SimulationEngine,
  target: NpcActor,
  impactTick: number,
  damage = target.vitals.hp,
): void {
  enqueueEnginePendingHit(engine, {
    sourceId: engine['worldState'].getPlayer()!.id,
    targetId: target.id,
    launchTick: engine.currentTick,
    impactTick,
    style: 'melee',
    attackKind: 'melee_slash',
    rolledDamage: damage,
    accuracySucceeded: damage > 0,
  });
}

describe('Verzik NPC hit audio', () => {
  it.each(VERZIK_NPC_HIT_AUDIO)('matches the local hit cues on capture tick $tick', ({ npcTypeId, splats, count }) => {
    const engine = setup({ start: npcTypeId === 8372 ? 'phase-two-combat' : 'phase-three' });
    const world = engine['worldState'];
    const target =
      world.getNpcs().find((npc) => npc.npcTypeId === npcTypeId) ??
      createVerzikNpc({ id: 'red-nylo', npcTypeId, position: [27, 26], size: 2, hp: 100, tick: 0 });
    if (!world.getNpc(target.id)) world.registerNpc(target);
    for (const damage of splats) queuePlayerHit(engine, target, 1, damage);
    advance(engine, 1);
    expect(engine.getLastTickEvents().filter(({ type }) => type === VERZIK_NPC_HIT_AUDIO_EVENT)).toHaveLength(count);
    queuePlayerHit(engine, target, 2, 1);
    advance(engine, 2);
    expect(engine.getLastTickEvents().filter(({ type }) => type === VERZIK_NPC_HIT_AUDIO_EVENT)).toHaveLength(1);
  });
});

describe('Verzik Phase 3', () => {
  it('connects the room across both overlay-only strips while keeping template collision', () => {
    // Cache 2772 at (31,21) and (33,21): underlay 0, overlay 103 and no blocked flag.
    const collisionMap = createCollisionMap(64, 64);
    collisionMap.flag(19, 15, CollisionFlag.OBJECT);
    const arena = refineVerzikArena({ bounds: null, walkableTiles: new Set(['32,20']), collisionMap });
    expect(arena.walkableTiles).toEqual(expect.objectContaining({ size: 579 }));
    expect(arena.walkableTiles?.has('31,21')).toBe(true);
    expect(arena.walkableTiles?.has('33,21')).toBe(true);
    expect(arena.walkableTiles?.has('19,15')).toBe(false);
    expect(arena.walkableTiles?.has('32,35')).toBe(false);
  });

  it('rebuilds the opening roster on setup edits', () => {
    const engine = setup();
    expect(engine.getState().npcs[0]).toMatchObject({ id: BOSS, npcTypeId: 8374, size: 7, hp: 2625 });
    engine.setMechanicsConfig({ [VERZIK_START_KEY]: 'enrage' });
    expect(engine.getState().npcs.map(({ npcTypeId, hp }) => [npcTypeId, hp])).toEqual([
      [8374, 525],
      [8386, 1],
    ]);
    engine.setMechanicsConfig({ [VERZIK_START_KEY]: 'phase-three' });
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625 })]);
  });

  it('opens Enrage with the same NPC positions when rebuilt at a prepared start tile', () => {
    const prepared = setup({ start: 'enrage', tile: [32, 20] });
    const tile: Coordinate = [31, 20];
    expect(prepared.prepareStartPosition(tile)?.to).toEqual(tile);
    prepared.finalizeStartPosition();

    const rebuilt = createSimulationEngineFromRunConfig(prepared.getRunConfig(), null);
    expect(rebuilt?.playerPosition).toEqual(tile);
    const npcPositions = (engine: SimulationEngine) => engine.getState().npcs.map(({ id, position }) => [id, position]);
    expect(npcPositions(rebuilt!)).toEqual(npcPositions(prepared));
  });

  it('opens Enrage on the same tornado tile before and after the room collision is baked', () => {
    // Entry builds the engine before the async arena bake, which does not recreate actors.
    clearResolvedArenaConfigs();
    const entry = setup({ start: 'enrage', tile: [32, 20] });
    installRoomArena();
    const rebuilt = createSimulationEngineFromRunConfig(entry.getRunConfig(), null)!;
    const tornadoTile = (engine: SimulationEngine) =>
      engine.getState().npcs.find(({ id }) => id === VERZIK_TORNADO_ID)?.position;
    expect(tornadoTile(entry)).toEqual([32, 23]);
    expect(tornadoTile(rebuilt)).toEqual([32, 23]);
  });

  it('uses Defence for incoming magic and accepts attacks through the normal action path', () => {
    const engine = setup({ roll: () => 0.1 });
    engine.setEquipment({ weapon: 11905 }); // Trident of the seas (full).
    expect(engine.getAdjustedTheoreticalDps()).toMatchObject({
      style: 'magic',
      baseDefenceRoll: (150 + 9) * (100 + 64),
    });
    engine.setBossHp(1);
    engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, 4);
    expect(engine.getState().encounterOutcome.phase).toBe('resolving');
  });

  it.each(
    PHASE_THREE_TIMELY_PRAYERS,
  )('checks $style protection one tick before impact (enraged=$enraged)', (capture) => {
    const { style, enraged } = capture;
    const magic = style === 'magic';
    const start = enraged ? 'enrage' : 'phase-three';
    const windup = enraged ? 5 : CAPTURES.opening.first;
    const cap = enraged ? 34 : 33;
    // A tank beside her: the style draw clears melee's 1/6 (1/2 enraged) and picks the projectile.
    const rolls = [magic ? (enraged ? 0.6 : 0.4) : 0.9, 0, 0.9999];
    const engine = setup({ start, roll: () => rolls.shift() ?? 0.4 });
    advance(engine, windup - 1);
    expect(cue(engine)).toEqual([]);
    advance(engine, windup);
    const [attack] = cue(engine);
    const projectile = attack?.projectiles[0];
    expect(attack?.animations).toEqual([expect.objectContaining({ clipId: style, delayCycles: 0 })]);
    expect(projectile).toMatchObject({ spotAnimId: magic ? 1594 : 1593, startDelayCycles: magic ? 53 : 62 });
    const impact = windup + Math.ceil(projectile!.endDelayCycles / 30);
    const prayerTick = impact - (capture.splat - capture.prayed);
    const projectileHits = () => engine.getDamageHistory().filter(({ attackType }) => attackType === style);
    advance(engine, prayerTick - 1);
    expect(projectileHits()).toEqual([]);
    engine.applyAction({ type: 'protectionPrayer', prayer: magic ? PrayerType.ProtectMagic : PrayerType.ProtectRange });
    advance(engine, prayerTick);
    engine.applyAction({ type: 'protectionPrayer', prayer: magic ? PrayerType.ProtectRange : PrayerType.ProtectMagic });
    advance(engine, impact);
    expect(projectileHits()).toEqual([
      expect.objectContaining({
        tick: impact,
        attackType: style,
        baseDamage: cap,
        effectiveDamage: Math.floor(cap / 2),
      }),
    ]);
  });

  it('shows the ranged windup before the projectile appears on a close-range hitsplat tick', () => {
    const trace = PHASE_THREE_CLOSE_RANGED;
    const rolls = [0.9, 0, 0.9999];
    const engine = setup({ tile: [32, 25], roll: () => rolls.shift() ?? 0.9 });
    engine['worldState'].getNpc(BOSS)!.debuffs = { boundUntilTick: 12 };
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    expect(cue(engine)[0]).toMatchObject({
      animations: [expect.objectContaining({ clipId: 'range', delayCycles: 0 })],
      projectiles: [expect.objectContaining({ startDelayCycles: trace.release, endDelayCycles: trace.arrival })],
    });
    const impact = windup + trace.splat - trace.windup;
    advance(engine, impact - 1);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
    advance(engine, impact);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({ tick: impact, attackType: 'range', effectiveDamage: 33, prayedCorrectly: false }),
    ]);
  });

  it('resolves both recorded enrage barbs when the next attack starts before the first impact', () => {
    const trace = PHASE_THREE_SOLE_SURVIVOR_RANGED;
    const [first, second] = trace.shots;
    const offset = 5 - first.windup;
    let rolls = [0.99, 0.9999, 0.9999];
    const engine = setup({
      start: 'enrage',
      tile: [...first.playerBefore],
      mechanics: { zealPrayer: true },
      roll: () => rolls.shift() ?? 0.99,
    });
    const world = engine['worldState'];
    const boss = world.getNpc(BOSS)!;
    const player = world.getPlayer()!;
    // Supply the captured windup tiles and isolate the two projectile queues.
    boss.debuffs = { boundUntilTick: 20 };
    world.removeActor(VERZIK_TORNADO_ID);
    boss.position = [...first.bossBefore];
    player.vitals.hp = player.stats.hitpoints.current = trace.hp;
    engine.queueBoostPrayer(PrayerType.Zeal);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMagic });
    advance(engine, first.windup + offset);
    expect(cue(engine)[0]?.projectiles[0]).toMatchObject({ spotAnimId: 1593, endDelayCycles: first.arrival });

    advance(engine, trace.protectRange + offset - 1);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
    advance(engine, trace.protectRange + offset);
    boss.position = [...second.bossBefore];
    player.position = [...second.playerBefore];
    rolls = [0.99, 0, 0.9999];
    advance(engine, second.windup + offset);
    expect(cue(engine)[0]?.projectiles[0]).toMatchObject({ spotAnimId: 1593, endDelayCycles: second.arrival });
    expect(engine.getDamageHistory()).toEqual([]);

    advance(engine, second.splat + offset);
    expect(engine.getDamageHistory()).toEqual(
      trace.shots.map(({ splat, damage }) =>
        expect.objectContaining({ tick: splat + offset, attackType: 'range', effectiveDamage: damage }),
      ),
    );
    expect(player.vitals.hp).toBe(trace.hp - second.damage);
  });

  it.each(PHASE_THREE_LATE_PRAYER)('lands full $style damage if the player prays on the splat tick', (capture) => {
    const isMagic = capture.style === 'magic';
    const rolls = [isMagic ? 0.4 : 0.9, 0, 0.9999];
    const engine = setup({ roll: () => rolls.shift() ?? 0.4 });
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    const projectile = cue(engine)[0]?.projectiles[0];
    expect(projectile?.spotAnimId).toBe(isMagic ? 1594 : 1593);
    expect(cue(engine)[0]?.graphics).toEqual(
      isMagic
        ? [
            {
              ...PHASE_THREE_IMPACT_GRAPHICS.magic,
              target: { kind: 'attached', actorId: 'player' },
              delayCycles: projectile!.endDelayCycles,
            },
          ]
        : [],
    );
    const splat = windup + Math.ceil(projectile!.endDelayCycles / 30);
    const prayerTick = splat - (capture.splat - capture.prayed);
    advance(engine, prayerTick - 1);
    expect(engine.getDamageHistory()).toEqual([]);
    engine.applyAction({
      type: 'protectionPrayer',
      prayer: isMagic ? PrayerType.ProtectMagic : PrayerType.ProtectRange,
    });
    advance(engine, splat);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({ tick: splat, baseDamage: 33, effectiveDamage: 33, prayedCorrectly: false }),
    ]);
  });

  it.each(
    PHASE_THREE_PROJECTILE_STREAKS.map((styles) => ({ styles })),
  )('can repeat a projectile style across consecutive basics before switching', ({ styles }) => {
    let roll = styles[0] === 'magic' ? 0.1 : 0.9;
    const engine = setup({ tile: [32, 19], mechanics: { infiniteHealth: true }, roll: () => roll });
    engine['worldState'].getNpc(BOSS)!.debuffs = { boundUntilTick: 80 };
    for (const [index, style] of styles.entries()) {
      if (index > 0) {
        const repeat = style === styles[index - 1];
        roll = style === 'magic' ? (repeat ? 0.6 : 0.1) : repeat ? 0.4 : 0.9;
      }
      advance(engine, CAPTURES.opening.first + 7 * index);
      const [attack] = cue(engine).flatMap(({ animations }) => animations);
      expect(attack?.clipId).toBe(style);
    }
  });

  it('can repeat the previous projectile style after a special', () => {
    // A:t370–420 and t441–469 repeat ranged across webs and yellows. E:t492–509 repeats it across green.
    let roll = 0.9;
    const engine = setup({ tile: [32, 17], mechanics: { infiniteHealth: true }, roll: () => roll });
    const spin = approachWebSpin(engine);
    const boss = engine['worldState'].getNpc(BOSS)!;
    boss.debuffs = { boundUntilTick: spin + 200 };
    const afterWebs = spin + CAPTURES.specials.webHold;
    advance(engine, afterWebs - 1);
    roll = 0.4;
    advance(engine, afterWebs);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('range');

    const yellows = afterWebs + 4 * 7;
    advance(engine, yellows);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('yellow');
    const afterYellows = yellows + CAPTURES.specials.yellowHold;
    advance(engine, afterYellows);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('range');

    const green = afterYellows + 4 * 7;
    advance(engine, green);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1598);
    advance(engine, green + 12);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('range');
  });

  it('can repeat the previous projectile style after melee', () => {
    // A:t321 is melee between two ranged basics, ending at t328.
    let roll = 0.9;
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => roll });
    engine['worldState'].getNpc(BOSS)!.debuffs = { boundUntilTick: 80 };
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('range');

    advance(engine, windup + 6, [32, 22]);
    roll = 0.1;
    advance(engine, windup + 7, [32, 20]);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('melee');
    roll = 0.4;
    advance(engine, windup + 14);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('range');
  });

  it.each([
    { start: 'phase-three', windup: 6, roll: 0.49, melee: true },
    { start: 'phase-three', windup: 6, roll: 0.51, melee: false },
    { start: 'enrage', windup: 5, roll: 0.49, melee: true },
    { start: 'enrage', windup: 5, roll: 0.51, melee: false },
  ])('melees a player beside her one time in two, from $start on a roll of $roll', ({ start, windup, roll, melee }) => {
    const engine = spendOpener(setup({ start, tile: SIDE, roll: () => roll }));
    advance(engine, windup);
    expect(cue(engine)[0]?.animations[0].clipId === 'melee').toBe(melee);
  });

  it('locks in melee before the player moves and deals damage two ticks later through melee prayer', () => {
    // Her second attack: the opener has no melee option.
    const rolls: number[] = [];
    const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => rolls.shift() ?? 0.4 });
    const t = CAPTURES.opening.first + 7;
    advance(engine, t - 1);
    rolls.push(0, 0, 0.9999);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
    advance(engine, t, [32, 20]);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('melee');
    expect(engine.playerPosition).toEqual([32, 20]);
    const meleeHits = () => engine.getDamageHistory().filter(({ tick }) => tick > t);
    expect(meleeHits()).toEqual([]);
    advance(engine, t + 2);
    expect(meleeHits()[0]).toMatchObject({ tick: t + 2, baseDamage: 63, effectiveDamage: 63 });
  });

  it('measures projectile flight from the tile before a windup step', () => {
    // A:t474–478 and B:t211 separate the actual origin from the post-move anchor.
    const engine = setup({ tile: [32, 19], mechanics: { infiniteHealth: true } });
    advance(engine, 6);
    expect(engine.getState().npcs[0].position).not.toEqual([29, 23]);
    expect(cue(engine)[0]?.projectiles[0]).toMatchObject({
      spotAnimId: 1594,
      sourcePosition: [32.5, 26.5],
      endDelayCycles: 158,
    });
    advance(engine, 11);
    expect(engine.getDamageHistory()).toEqual([]);
    advance(engine, 12);
    expect(engine.getDamageHistory()[0]?.tick).toBe(12);
  });

  it.each([
    { escaped: false, tile: [35, 26], damage: 7 },
    { escaped: true, tile: [35, 25], damage: undefined },
  ] as const)('explodes two ticks after the Nylocas approaches (escaped=$escaped)', ({ tile, damage }) => {
    const { spawnTick, approachTick, explosionTick, despawnTick, position } = NYLO_FUSE_CAPTURE;
    const engine = setup({ tile: [35, 29] });
    const id = 'verzik-nylo-explosion';
    const nylo = nylocas(id, 8382, [...position], 1 + spawnTick - approachTick);
    nylo.debuffs = { boundUntilTick: 2 };
    engine['worldState'].registerNpc(nylo);
    advance(engine, 2, [...tile]);
    expect(engine.playerPosition).toEqual(tile);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id, position }));
    expect(engine.getDamageHistory()).toEqual([]);
    const explosion = 1 + explosionTick - approachTick;
    advance(engine, explosion);
    expect(cue(engine)[0]?.animations).toContainEqual(expect.objectContaining({ actorId: id, clipId: 'explode' }));
    const hit = engine.getDamageHistory().find(({ source }) => source === 'Verzik Nylocas');
    expect(hit?.effectiveDamage).toBe(damage);
    expect(hit?.tick).toBe(damage === undefined ? undefined : explosion);
    const despawn = 1 + despawnTick - approachTick;
    advance(engine, despawn - 1);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id, untargetable: true }));
    advance(engine, despawn);
    expect(engine.getState().npcs.some((actor) => actor.id === id)).toBe(false);
  });

  // A chasing Nylocas west of the player: it steps at 1, 2 and 3, making cardinal contact on 3.
  const killNylocas = (spawnAge: number, from: Coordinate, lethal: number) => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const nylo = nylocas('verzik-nylo-killed', 8381, from, -spawnAge);
    engine['worldState'].registerNpc(nylo);
    advance(engine, lethal - 1);
    queuePlayerHit(engine, nylo, lethal);
    advance(engine, lethal);
    expect(nylo.vitals.hp).toBe(0);
    return { engine, nylo, present: () => engine.getState().npcs.find(({ id }) => id === nylo.id) };
  };
  const explosions = (engine: SimulationEngine, id: string) =>
    cue(engine)
      .flatMap(({ animations }) => animations)
      .filter((animation) => animation.actorId === id && animation.clipId === 'explode');

  // Overkill follows the shared hit-queue promotion, unverified for these adds: another accepted hit
  // after the lethal one processes the death on the kill tick, so the kill tick has no turn.
  const promotedKill = (nylo: NpcActor) => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const encounter = engine['encounter'] as VerzikEncounter;
    const defeats: number[] = [];
    const onNpcDefeated = encounter.onNpcDefeated.bind(encounter);
    encounter.onNpcDefeated = (defeat, ctx, ownership) => {
      if (defeat.npcId === nylo.id) defeats.push(defeat.tick);
      onNpcDefeated(defeat, ctx, ownership);
    };
    engine['worldState'].registerNpc(nylo);
    return { engine, defeats };
  };
  const present = (engine: SimulationEngine, id: string) => engine.getState().npcs.find((npc) => npc.id === id);
  const playerHitsOn = (engine: SimulationEngine, id: string) =>
    engine
      .getDamageHistory()
      .filter((hit) => hit.targetId === id)
      .map(({ tick, effectiveDamage }) => [tick, effectiveDamage]);

  it('loses the kill-tick step when a second splat in the same pass promotes a chasing Nylocas’ death', () => {
    // Walking from tick 1 (age 4), so unpromoted it would step on the kill tick 2 as well.
    const nylo = nylocas('verzik-nylo-overkill', 8381, [SIDE[0] + 4, SIDE[1]], -3);
    const { engine, defeats } = promotedKill(nylo);
    advance(engine, 1);
    queuePlayerHit(engine, nylo, 2);
    queuePlayerHit(engine, nylo, 2, 5);
    advance(engine, 2);
    expect(nylo.death).toMatchObject({ killTick: 2, processTick: 2, status: 'started' });
    expect(nylo.position).toEqual([SIDE[0] + 3, SIDE[1]]);
    expect(nylo.lastStepTick).toBe(1);
    // max(processTick 2, last step 1 + 2), and removal two ticks into the clip.
    expect(present(engine, nylo.id)).toMatchObject({ alive: false, deathAnimationTick: 3 });
    for (let tick = 3; tick < 5; tick++) {
      advance(engine, tick);
      expect(present(engine, nylo.id)).toMatchObject({ alive: false, position: [SIDE[0] + 3, SIDE[1]] });
      expect(explosions(engine, nylo.id)).toEqual([]);
    }
    advance(engine, 5);
    expect(present(engine, nylo.id)).toBeUndefined();
    advance(engine, 8);
    expect(playerHitsOn(engine, nylo.id)).toEqual([
      [2, 18],
      [2, 0],
    ]);
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik Nylocas')).toEqual([]);
    expect(defeats).toEqual([2]);
  });

  it('processes a stationary Nylocas’ death on the kill tick while an accepted thrall hit is pending', () => {
    const nylo = nylocas('verzik-nylo-pending-thrall', 8383, [43, 22], 0);
    nylo.debuffs = { boundUntilTick: 30 };
    const { engine, defeats } = promotedKill(nylo);
    advance(engine, 9);
    queuePlayerHit(engine, nylo, 10);
    queueThrallHit(engine, nylo, 11, 7);
    advance(engine, 10);
    expect(nylo.death).toMatchObject({ killTick: 10, processTick: 10, status: 'started' });
    // It never stepped, so the clip starts as its death is processed.
    expect(nylo.lastStepTick).toBeUndefined();
    expect(present(engine, nylo.id)).toMatchObject({ alive: false, position: [43, 22], deathAnimationTick: 10 });
    advance(engine, 11);
    expect(present(engine, nylo.id)).toMatchObject({ alive: false, position: [43, 22] });
    expect(explosions(engine, nylo.id)).toEqual([]);
    advance(engine, 12);
    expect(present(engine, nylo.id)).toBeUndefined();
    advance(engine, 15);
    expect(playerHitsOn(engine, nylo.id)).toEqual([
      [10, 18],
      [11, 0],
    ]);
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik Nylocas')).toEqual([]);
    expect(defeats).toEqual([10]);
  });

  it('plays the ordinary death two ticks after a lethal hit on its last step and removes it two later', () => {
    const trace = NYLO_DIRECT_KILL;
    const offset = 2 - trace.lethal;
    // Walking (age 4 on tick 1) but not yet armed, so it still steps on the lethal tick.
    const { engine, nylo, present } = killNylocas(3, [SIDE[0] + 4, SIDE[1]], trace.lethal + offset);
    expect(nylo.lastStepTick).toBe(trace.lastStep + offset);
    expect(present()).toMatchObject({ alive: false, deathAnimationTick: trace.animation + offset });
    advance(engine, trace.removal + offset - 1);
    expect(present()).toMatchObject({ alive: false, position: nylo.position });
    advance(engine, trace.removal + offset);
    expect(present()).toBeUndefined();
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik Nylocas')).toEqual([]);
  });

  it('dies instead of exploding when killed during its fuse, a tick after its last step', () => {
    const trace = NYLO_KILL_AFTER_LAST_STEP;
    const offset = 1 - trace.lastStep;
    // Armed: its contact step on tick 1 lights the fuse for tick 3.
    const { engine, nylo, present } = killNylocas(5, [SIDE[0] + 2, SIDE[1]], trace.lethal + offset);
    expect(nylo.lastStepTick).toBe(trace.lastStep + offset);
    expect(present()).toMatchObject({ alive: false, deathAnimationTick: trace.animation + offset });
    for (let tick = trace.lethal + offset + 1; tick < trace.removal + offset; tick++) {
      advance(engine, tick);
      expect(explosions(engine, nylo.id)).toEqual([]);
      expect(present()).toMatchObject({ alive: false });
    }
    advance(engine, trace.removal + offset);
    expect(present()).toBeUndefined();
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik Nylocas')).toEqual([]);
  });

  it('would have exploded on the death tick had the fuse run, so the kill is what stops it', () => {
    // The same Nylocas, unharmed, explodes beside the player two ticks after its contact step.
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const nylo = nylocas('verzik-nylo-armed', 8381, [SIDE[0] + 2, SIDE[1]], -5);
    engine['worldState'].registerNpc(nylo);
    advance(engine, 1);
    expect(nylo.lastStepTick).toBe(1);
    advance(engine, 3);
    expect(explosions(engine, nylo.id)).toHaveLength(1);
  });

  it('does not explode when the lethal hit lands on its explosion tick', () => {
    // Armed by its contact step on tick 1, due to explode on 3, and killed on 3.
    const { engine, nylo, present } = killNylocas(5, [SIDE[0] + 2, SIDE[1]], 3);
    expect(nylo.lastStepTick).toBe(1);
    expect(explosions(engine, nylo.id)).toEqual([]);
    expect(present()).toMatchObject({ alive: false, deathAnimationTick: 4 });
    advance(engine, 5);
    expect(present()).toMatchObject({ alive: false });
    advance(engine, 6);
    expect(present()).toBeUndefined();
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik Nylocas')).toEqual([]);
  });

  it.each([
    [8381, 8005],
    [8382, 7998],
    [8383, 7991],
  ])('gives Nylocas %i its ordinary death clip %i, held until the encounter removes it', (npcTypeId, deathSeqId) => {
    expect(VERZIK_NYLOCAS.find((variant) => variant.npcTypeId === npcTypeId)?.deathSeqId).toBe(deathSeqId);
    expect(VERZIK_RENDER_CONFIG.preloadNpcTypes?.find((type) => type.npcTypeId === npcTypeId)).toMatchObject({
      deathSeqId,
      holdDeathUntilRemoved: true,
    });
  });

  it.each([
    // Blert.io solo summons with Verzik's footprint two tiles or closer to the north anchor (31,32):
    { boss: [26, 26], tile: [29, 25], spawn: [41, 31], run: 'ec102d3a-8b18-4f56-b0de-ce985706e294 t1150' },
    { boss: [29, 24], tile: [32, 23], spawn: [41, 31], run: 'ae5e8bc1-4d1d-4d41-ad5d-28d34fa7b0bc t937' },
    { boss: [27, 24], tile: [30, 23], spawn: [41, 31], run: '4f2e6f61-8629-4a9a-a456-f598e5551020 t1807' },
    // Three tiles or more: the north anchor, as in all 93 such solo summons.
    { boss: [29, 23], tile: [32, 22], spawn: [31, 32], run: 'three tiles away' },
  ] as const)('summons the Phase 3 Nylocas at $spawn with Verzik at $boss ($run)', ({ boss, tile, spawn }) => {
    const engine = setup({ tile: [...tile], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine['worldState'].getNpc(BOSS)!.position = [...boss];
    prepareNextSpecial(engine, 'nylocas');
    advance(engine, CAPTURES.opening.first);
    expect(engine['worldState'].getNpc(BOSS)!.position).toEqual(boss);
    expect(engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId >= 8381 && npcTypeId <= 8383)).toEqual([
      expect.objectContaining({ position: spawn }),
    ]);
  });

  it.each([
    // South-east exterior diagonal: one band further than the nearest edge (Blert.io, 17/17 Normal Mode).
    { name: 'south-east', offset: [2, -1], damage: 24 },
    { name: 'south-east', offset: [3, -2], damage: 7 },
    { name: 'south-east', offset: [4, -3], damage: undefined },
    // The other exterior diagonals and the axes keep the nearest-edge Chebyshev band.
    { name: 'north-east', offset: [2, 2], damage: 40 },
    { name: 'north-east', offset: [3, 3], damage: 24 },
    { name: 'north-east', offset: [4, 4], damage: 7 },
    { name: 'north-west', offset: [-1, 2], damage: 40 },
    { name: 'north-west', offset: [-2, 3], damage: 24 },
    { name: 'north-west', offset: [-3, 4], damage: 7 },
    { name: 'south-west', offset: [-1, -1], damage: 40 },
    { name: 'south-west', offset: [-2, -2], damage: 24 },
    { name: 'south-west', offset: [-3, -3], damage: 7 },
    { name: 'axial', offset: [2, 0], damage: 40 },
    { name: 'axial', offset: [0, -2], damage: 24 },
    { name: 'axial', offset: [4, 0], damage: 7 },
    { name: 'axial', offset: [1, -4], damage: undefined },
    { name: 'inside', offset: [1, 0], damage: 56 },
  ] as const)('blasts a player at $name offset $offset from its southwest tile for $damage', ({ offset, damage }) => {
    const sw: Coordinate = [40, 26];
    const tile: Coordinate = [sw[0] + offset[0], sw[1] + offset[1]];
    const engine = setup({ tile, mechanics: { infiniteHealth: true } });
    const id = 'verzik-nylo-blast';
    const nylo = nylocas(id, 8381, sw, -10);
    nylo.debuffs = { boundUntilTick: 30 };
    nylo.state.explodesAt = 3;
    engine['worldState'].registerNpc(nylo);
    advance(engine, 3);
    expect(engine.playerPosition).toEqual(tile);
    expect(
      engine
        .getDamageHistory()
        .filter(({ source }) => source === 'Verzik Nylocas')
        .map(({ effectiveDamage }) => effectiveDamage),
    ).toEqual(damage === undefined ? [] : [damage]);
  });

  it('explodes at age 26 and leaves at 29 without contact', () => {
    // Blert.io, 250 Normal Mode recordings reaching Verzik, 50 per scale, archived 2026-12-18: all 31
    // adds removed at age 29 first stepped at +3. Duo 9d74e7b8-8913-409e-acdf-e7cc74e54228: spawn t715,
    // first step t718, last step t739, removed t744.
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const id = 'verzik-nylo-timeout';
    const nylo = nylocas(id, 8381, [43, 22], 0);
    nylo.debuffs = { boundUntilTick: 30 };
    engine['worldState'].registerNpc(nylo);
    const explodes = () =>
      cue(engine)
        .flatMap(({ animations }) => animations)
        .some(({ actorId, clipId }) => actorId === id && clipId === 'explode');
    for (let tick = 1; tick <= 25; tick++) {
      advance(engine, tick);
      expect(explodes(), `tick ${tick}`).toBe(false);
    }
    advance(engine, 26);
    expect(explodes()).toBe(true);
    expect(engine.getDamageHistory().find(({ source }) => source === 'Verzik Nylocas')).toBeUndefined();
    advance(engine, 28);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id }));
    advance(engine, 29);
    expect(engine.getState().npcs.find((actor) => actor.id === id)).toBeUndefined();
  });

  it('takes its last step without contact at age 24, two ticks before the blast', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const id = 'verzik-nylo-timeout-steps';
    const nylo = nylocas(id, 8381, [43, 22], 0);
    // Held until its 24th tick, far from the player.
    nylo.debuffs = { boundUntilTick: 24 };
    engine['worldState'].registerNpc(nylo);
    const positions: Coordinate[] = [];
    for (let tick = 23; tick <= 26; tick++) {
      advance(engine, tick);
      positions.push([...engine['worldState'].getNpc(id)!.position] as Coordinate);
    }
    expect(positions[1]).not.toEqual(positions[0]);
    expect(positions[2]).toEqual(positions[1]);
    expect(positions[3]).toEqual(positions[1]);
  });

  it('explodes from a late S6 contact fuse on the same tick as the timeout', () => {
    const trace = PHASE_THREE_NYLO_LATE_FUSE;
    const engine = setup({ tile: [...trace.adjacent] });
    const id = 'verzik-nylo-late-fuse';
    const offset = 1 - trace.armed;
    engine['worldState'].registerNpc(nylocas(id, trace.npcTypeId, [...trace.position], trace.spawn + offset));
    for (const [i, tile] of trace.escape.entries()) {
      advance(engine, i + 1, [...tile]);
      expect(engine.playerPosition).toEqual(tile);
      expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id, position: trace.position }));
      expect(cue(engine).flatMap(({ animations }) => animations)).not.toContainEqual(
        expect.objectContaining({ actorId: id, clipId: 'explode' }),
      );
    }
    advance(engine, trace.explosion + offset);
    expect(cue(engine).flatMap(({ animations }) => animations)).toContainEqual(
      expect.objectContaining({ actorId: id, clipId: 'explode' }),
    );
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik Nylocas')).toEqual([]);
    advance(engine, trace.removal + offset);
    expect(engine.getState().npcs.some((npc) => npc.id === id)).toBe(false);
  });

  it('uses the two-tile damage band when a player runs from a fusing Nylocas', () => {
    const trace = NYLO_TWO_TILE_HIT;
    const engine = setup({ tile: [...trace.from] });
    const nylo = nylocas(
      'verzik-nylo-two-tile',
      trace.npcTypeId,
      [...trace.position],
      1 + trace.spawnTick - trace.approachTick,
    );
    engine['worldState'].registerNpc(nylo);
    advance(engine, 2, [...trace.target]);
    expect(engine.playerPosition).toEqual(trace.target);
    expect(engine.getDamageHistory()).toEqual([]);
    advance(engine, 3);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source: 'Verzik Nylocas', tick: 3, effectiveDamage: trace.damage }),
    );
  });

  it.each(NYLO_PURSUIT_CAPTURE)('pursues the target from $from toward $target', ({ from, target, to }) => {
    const engine = setup({ tile: [...target] });
    const id = 'verzik-nylo-pursuit';
    engine['worldState'].registerNpc(nylocas(id, 8381, [...from], 0));
    advance(engine, NYLO_NORTH_SPAWN.approachDelay);
    expect(engine.getState().npcs.find((actor) => actor.id === id)?.position).toEqual(to);
  });

  it('takes the diagonal-first walk to center and faces its dominant axis at spin start', () => {
    const trace = WEB_WALK_CAPTURE;
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const spin = beginWebSpin(engine, [...trace.from]);
    const boss = engine['worldState'].getNpc(BOSS)!;
    expect(trace.steps.map((_, i) => boss.history.get(spin - trace.steps.length + 1 + i))).toEqual(trace.steps);
    expect(boss.facing).toBe(trace.spinFacing);
  });

  it.each([false, true])('requires a fresh attack on the first spin tick (clicked=%s)', (clickedOnSpin) => {
    const trace = WEB_ATTACK_OPENING_CAPTURE;
    const engine = setup({ tile: [...trace.playerTile], mechanics: { infiniteHealth: true } });
    engine.setEquipment({ weapon: 22325 });
    const boss = engine['worldState'].getNpc(BOSS)!;
    boss.position = [...trace.from];
    prepareNextSpecial(engine, 'webs');
    const walkStart = CAPTURES.opening.first;
    const lastStep = walkStart + trace.lastStep - trace.walkStart;
    const spin = walkStart + trace.spin - trace.walkStart;
    const playerAttacked = () =>
      engine.getLastTickEvents().some((event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'player');

    advance(engine, walkStart - 1);
    for (let tick = walkStart; tick <= lastStep; tick++) {
      engine.applyAction({ type: 'attackTarget', targetId: BOSS });
      advance(engine, tick);
      expect(isNpcTargetable(boss, tick)).toBe(true);
      expect(playerAttacked()).toBe(false);
      expect(engine.getAttackTarget()).toBeNull();
    }
    expect(boss.position).toEqual([29, 21]);

    if (clickedOnSpin) engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, spin);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('web');
    expect(playerAttacked()).toBe(clickedOnSpin);

    engine.applyAction({ type: 'attackTarget', targetId: null });
    advance(engine, spin + 1, [30, 20]);
    expect(engine.playerPosition).toEqual([30, 20]);
  });

  it.each(WEB_PUSH_CAPTURES)('pushes an overlapping player from $from to $to and closes the footprint', (trace) => {
    const engine = setup({ tile: [...trace.from], mechanics: { infiniteHealth: true } });
    const spin = beginWebSpin(engine);
    const boss = engine['worldState'].getNpc(BOSS)!;
    expect(engine.getLastTickEvents().find((event) => isCoreEvent(event, 'player_forced_move'))).toMatchObject({
      from: trace.from,
      to: trace.to,
      sequenceId: trace.sequenceId,
    });
    expect(engine.playerPosition).toEqual(trace.to);
    const pathInside = (): void => {
      const [x, y] = engine.playerPosition;
      expect(x < 29 || x > 35 || y < 21 || y > 27).toBe(true);
    };
    for (let tick = spin + 1; tick < spin + trace.hold; tick++) {
      expect(boss.combat.targetId).toBeNull();
      advance(engine, tick, [32, 24]);
      pathInside();
    }
    expect(boss.combat.targetId).toBeNull();
    advance(engine, spin + trace.hold);
    expect(boss.combat.targetId).toBe(engine['worldState'].getPlayer()!.id);
  });

  it.each([
    // tob-normal-mage-packet-data-1.txt t2618, t2625 and t2634; tob-hmt-5-packet-data-1(no-maiden).txt
    // t7262 and t7267. The nearest octant would give south-west, north-west, north-west, south-west and
    // north-west.
    { offset: [-4, -2], facing: 512, name: 'west' },
    { offset: [-12, 5], facing: 512, name: 'west' },
    { offset: [-5, 10], facing: 1024, name: 'north' },
    { offset: [-2, 4], facing: 1024, name: 'north' },
    // Clear-cut and boundary cases of the same 2:1 rule.
    { offset: [-4, -4], facing: 256, name: 'south-west' },
    { offset: [4, 2], facing: 1536, name: 'east' },
    { offset: [2, -4], facing: 0, name: 'south' },
    { offset: [4, -2], facing: 1792, name: 'south-east' },
  ] as const)('turns during the spin to face $name of her centre for a player at $offset', ({ offset, facing }) => {
    // The turns fit the tornado's 2:1 step rule from her centre tile to the player's pre-move tile
    // (Hard Mode 81/81, Normal Mode 16/16), not the nearest octant (66/81 and 13/16).
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true } });
    const spin = beginWebSpin(engine);
    const boss = engine['worldState'].getNpc(BOSS)!;
    const tile: Coordinate = [32 + offset[0], 24 + offset[1]];
    expect(isWalkableTile(...tile)).toBe(true);
    advance(engine, spin + 4);
    engine['worldState'].getPlayer()!.position = tile;
    advance(engine, spin + 5, tile);
    expect(boss.position).toEqual([29, 21]);
    expect(boss.facing).toBe(facing);
  });

  it.each(WEB_OPENINGS)('matches the web-spinning opener facing $facing after $previousSpins prior spins', (trace) => {
    const tile: Coordinate = [26, 21];
    const engine = setup({ tile, mechanics: { infiniteHealth: true } });
    const spin = beginWebSpin(engine, [...trace.from], trace.previousSpins);
    expect(engine['worldState'].getNpc(BOSS)!.facing).toBe(trace.facing);
    const webTargets = () =>
      cue(engine)
        .flatMap(({ projectiles }) => projectiles)
        .filter(({ spotAnimId }) => spotAnimId === 1601)
        .map(({ target }) => (target.kind === 'tile' ? target.position : expect.fail('Expected a tile target')));
    const expectNearPlayer = (targets: Coordinate[]): void => {
      expect(targets).toHaveLength(3);
      for (const [x, y] of targets) {
        expect(x).toBeGreaterThanOrEqual(tile[0] - 3);
        expect(x).toBeLessThanOrEqual(tile[0] + 2);
        expect(y).toBeGreaterThanOrEqual(tile[1] - 3);
        expect(y).toBeLessThanOrEqual(tile[1] + 2);
      }
    };
    advance(engine, spin + 3);
    const first = webTargets();
    if (trace.opening === null) {
      expect(first).toEqual([]);
    } else if (trace.opening === 0) {
      expectNearPlayer(first);
    } else {
      expect(first).toHaveLength(3);
      for (const [x] of first) expect((x - 32) * trace.opening).toBeGreaterThanOrEqual(9);
    }
    advance(engine, spin + 4);
    expectNearPlayer(webTargets());
  });

  it('throws three distance-timed webs per volley and allows multiple webs on the same tile', () => {
    const tile: Coordinate = [26, 21];
    const engine = setup({ tile, mechanics: { infiniteHealth: true } });
    const spin = approachWebSpin(engine);
    expect(spin).toBeGreaterThan(0);
    // Three near-player launches on each server tick from the first spin's +4.
    // B:t283–299 records a two-tick flight and a fourteen-tick lifetime.
    const shots = [];
    for (const tick of [spin + 4, spin + 5]) {
      advance(engine, tick);
      const volley = cue(engine)
        .flatMap(({ projectiles }) => projectiles)
        .filter(({ spotAnimId }) => spotAnimId === 1601);
      expect(volley).toHaveLength(3);
      expect(new Set(volley.map(({ target }) => JSON.stringify(target))).size).toBe(3);
      for (const shot of volley) {
        if (shot.target.kind !== 'tile') expect.fail('Web must target a tile');
        const [x, y] = shot.target.position;
        expect(x).toBeGreaterThanOrEqual(tile[0] - 3);
        expect(x).toBeLessThanOrEqual(tile[0] + 2);
        expect(y).toBeGreaterThanOrEqual(tile[1] - 3);
        expect(y).toBeLessThanOrEqual(tile[1] + 2);
        const distance = Math.max(Math.abs(x - 32), Math.abs(y - 24));
        expect(shot.endDelayCycles).toBe(30 * Math.floor(distance / 2));
        shots.push({ tile: shot.target.position, tick: tick + Math.floor(distance / 2) });
      }
    }
    const actorsByTile = new Map<string, number>();
    for (const tick of [...new Set(shots.map((shot) => shot.tick))].sort((a, b) => a - b)) {
      advance(engine, tick);
      for (const shot of shots.filter((shot) => shot.tick === tick)) {
        const key = shot.tile.toString();
        const expected = (actorsByTile.get(key) ?? 0) + 1;
        actorsByTile.set(key, expected);
        expect(
          engine.getState().npcs.filter(({ npcTypeId, position }) => npcTypeId === 8376 && position.toString() === key)
            .length,
        ).toBeGreaterThanOrEqual(expected);
      }
    }
    expect(Math.max(...actorsByTile.values())).toBe(2);
    advance(engine, spin + 12);
    expect(
      cue(engine)
        .flatMap(({ projectiles }) => projectiles)
        .filter(({ spotAnimId }) => spotAnimId === 1601),
    ).toHaveLength(3);

    // C:t595–601 retains already-landed webs during the death form.
    const defeatTick = engine.currentTick;
    engine.setBossHp(0);
    advance(engine, defeatTick + 2);
    expect(engine.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toContain(VERZIK_DEATH_FORM_NPC_ID);
    expect(engine.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toContain(8376);
    advance(engine, defeatTick + 8);
    expect(engine.getState().npcs).toEqual([]);
  });

  it('launches the final web volley before moving away from the center', () => {
    const observed = WEB_SPIN_FINAL_VOLLEY;
    const engine = setup({ tile: [24, 21], mechanics: { infiniteHealth: true } });
    const spin = approachWebSpin(engine);
    const launch = spin + observed.launch - observed.spin;
    const boss = () => engine.getState().npcs.find(({ id }) => id === BOSS)!;
    advance(engine, launch - 1);
    const anchor = boss().position;
    advance(engine, launch);
    expect(boss().position).not.toEqual(anchor);
    const shots = cue(engine)
      .flatMap(({ projectiles }) => projectiles)
      .filter(({ spotAnimId }) => spotAnimId === 1601);
    expect(shots.map(({ sourcePosition }) => sourcePosition)).toEqual(Array(3).fill(observed.source));
  });

  it('expires an overlapping web on the same tick as the first web on that tile', () => {
    const trace = WEB_OVERLAP_CAPTURE;
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const offset = 1 - trace.arrivals[0];
    const encounter = engine['encounter'] as VerzikEncounter;
    encounter['webFlights'] = trace.arrivals.map((tick) => ({ tile: [...trace.tile], landTick: tick + offset }));
    const webs = () => engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === 8376);

    advance(engine, trace.arrivals[0] + offset);
    expect(webs()).toHaveLength(1);
    advance(engine, trace.arrivals[1] + offset);
    expect(webs()).toHaveLength(2);
    advance(engine, trace.expiry + offset - 1);
    expect(webs()).toHaveLength(2);
    advance(engine, trace.expiry + offset);
    expect(webs()).toEqual([]);
  });

  it('draws one ground web from landing through the shared expiration tick of overlapping actors', () => {
    const trace = WEB_OVERLAP_CAPTURE;
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const offset = 2 - trace.arrivals[0];
    const encounter = engine['encounter'] as VerzikEncounter;
    encounter['webFlights'] = trace.arrivals.map((tick) => ({ tile: [...trace.tile], landTick: tick + offset }));
    const sceneObjects = VERZIK_RENDER_CONFIG.createSceneObjectController?.();
    const draw = (state = engine.getState()) =>
      sceneObjects
        ?.update({
          state,
          currentTick: state.currentTick,
          interpolatedTick: state.currentTick,
          terrainHeights: null,
        })
        .filter(({ classification }) => classification === 'groundDecal');

    advance(engine, 1);
    expect(draw()).toEqual([]);
    advance(engine, 2);
    const landing = engine.getState();
    const [localX, localY] = trace.tile;
    expect(draw()).toEqual([
      expect.objectContaining({
        classification: 'groundDecal',
        style: { depthBias: GROUND_GRAPHIC_TIE_BREAK_DEPTH_BIAS },
        data: expect.objectContaining({ locId: 32734, localX, localY }),
      }),
    ]);
    advance(engine, trace.arrivals[1] + offset);
    expect(draw()).toEqual(draw(landing));
    advance(engine, trace.expiry + offset);
    expect(draw()).toEqual([]);
    expect(draw(landing)).toHaveLength(1);
  });

  it('lets the player leave a tile on the tick a new web lands', () => {
    const trace = WEB_STEP_OFF_ON_LANDING;
    const engine = setup({ tile: [...trace.tile] });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [{ tile: [...trace.tile], landTick: 1 }];

    advance(engine, 1, [...trace.to]);
    expect(engine.playerPosition).toEqual(trace.to);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ npcTypeId: 8376, position: trace.tile }));
    advance(engine, 15);
    expect(engine.getDamageHistory()).toEqual([]);
  });

  // The ordinary volley's candidate tiles around a pre-move tile, in the sampler's column-major order,
  // with Verzik spinning at the anchor.
  const webCandidates = ([px, py]: Coordinate): Coordinate[] => {
    const tiles: Coordinate[] = [];
    for (let x = px - 3; x <= px + 2; x++) {
      for (let y = py - 3; y <= py + 2; y++) {
        const inFootprint = x >= 29 && x <= 35 && y >= 21 && y <= 27;
        if (isWalkableTile(x, y) && !inFootprint) tiles.push([x, y]);
      }
    }
    return tiles;
  };
  // Combat draws that make one volley take `targets` in order, each drawn from what is left.
  const webDraws = (player: Coordinate, targets: Coordinate[]): number[] => {
    const left = webCandidates(player);
    return targets.map((target) => {
      const index = left.findIndex(([x, y]) => x === target[0] && y === target[1]);
      expect(index).toBeGreaterThanOrEqual(0);
      left.splice(index, 1);
      return (index + 0.5) / (left.length + 1);
    });
  };
  const webShots = (engine: SimulationEngine) =>
    cue(engine)
      .flatMap(({ projectiles }) => projectiles)
      .filter(({ spotAnimId }) => spotAnimId === 1601);

  it('binds a stationary player under a web from the spin volley and snaps it at expiry', () => {
    const player: Coordinate = [32, 20];
    const rolls: number[] = [];
    // Otherwise each volley takes the last candidates, two columns east of the player.
    const engine = setup({ tile: player, mechanics: { infiniteHealth: true }, roll: () => rolls.shift() ?? 0.999 });
    const spin = beginWebSpin(engine);
    advance(engine, spin + 4, player);
    rolls.push(...webDraws(player, [player]));
    advance(engine, spin + 5, player);
    expect(webShots(engine)).toContainEqual(
      expect.objectContaining({ target: { kind: 'tile', position: player }, endDelayCycles: 60 }),
    );
    const land = spin + 7;
    advance(engine, land, player);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ npcTypeId: 8376, position: player }));
    const away: Coordinate = [30, 20];
    for (let tick = land + 1; tick < land + 14; tick++) {
      advance(engine, tick, away);
      expect(engine.playerPosition).toEqual(player);
    }
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik webs')).toEqual([]);
    advance(engine, land + 14, player);
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik webs')).toEqual([
      expect.objectContaining({ tick: land + 14 }),
    ]);
    advance(engine, land + 15, away);
    expect(engine.playerPosition).toEqual(away);
  });

  it('lets a player run through active webs without binding them', () => {
    // tob-normal-mage-packet-data-1.txt t2648–2649: the player runs from (33,34) to (31,34) across the
    // web at (32,34), then on to (29,34) across the web at (30,34), and is not held.
    const engine = setup({ tile: [33, 34], mechanics: { infiniteHealth: true } });
    if (!engine['worldState'].getPlayer()!.isRunEnabled) engine.applyAction({ type: 'runToggle' });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [
      { tile: [32, 34], landTick: 1 },
      { tile: [30, 34], landTick: 1 },
    ];
    advance(engine, 1, [33, 34]);
    expect(engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === 8376)).toHaveLength(2);
    advance(engine, 2, [31, 34]);
    expect(engine.playerPosition).toEqual([31, 34]);
    advance(engine, 3, [29, 34]);
    expect(engine.playerPosition).toEqual([29, 34]);
    expect(engine.getLastTickEvents()).not.toContainEqual(
      expect.objectContaining({ overheadText: 'I was stuck in a web!' }),
    );
    advance(engine, 4, [27, 34]);
    expect(engine.playerPosition).toEqual([27, 34]);
  });

  it('can throw a volley that leaves a stationary player’s tile clear', () => {
    // tob-hmt-5-packet-data-1(no-maiden).txt t7263: the player stands at (28,24) and all three webs
    // land three tiles west, at (25,23), (25,26) and (25,24). The sampler has no mandatory web on the
    // player's tile.
    const player: Coordinate = [28, 24];
    const targets: Coordinate[] = [
      [25, 23],
      [25, 26],
      [25, 24],
    ];
    const rolls: number[] = [];
    const engine = setup({ tile: player, mechanics: { infiniteHealth: true }, roll: () => rolls.shift() ?? 0.999 });
    const spin = beginWebSpin(engine);
    advance(engine, spin + 4, player);
    rolls.push(...webDraws(player, targets));
    advance(engine, spin + 5, player);
    expect(webShots(engine).map(({ target }) => target)).toEqual(
      targets.map((position) => ({ kind: 'tile', position })),
    );
  });

  it('takes the snap after running onto a web on its last active tick', () => {
    const { land, enter, snap, from, tile, damage } = WEB_LAST_TICK_ENTRY;
    const engine = setup({ tile: [...from], roll: () => 0.99 });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [{ tile: [...tile], landTick: 1 }];

    advance(engine, enter - land);
    advance(engine, enter - land + 1, [...tile]);
    expect(engine.playerPosition).toEqual(tile);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ overheadText: 'I was stuck in a web!', overheadTextPlugin: 'tobMistakes' }),
    );
    advance(engine, snap - land + 1);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source: 'Verzik webs', tick: snap - land + 1, effectiveDamage: damage }),
    );
  });

  it('scales a snap to the remaining health of the damaged web', () => {
    const { land, hit, snap, tile, damage } = WEB_PARTIAL_BREAK;
    // A party of four's web has 8 HP, and 4 left after the hit.
    const engine = setup({ tile: [...tile], roll: () => 0.88, mechanics: { [RAID_SCALE_KEY]: '4' } });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [{ tile: [...tile], landTick: 1 }];
    advance(engine, hit - land);
    const web = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8376)!;
    queuePlayerHit(engine, web, hit - land + 1, 4);
    advance(engine, hit - land + 1);
    expect(web.vitals).toEqual({ hp: 4, maxHp: 8 });
    advance(engine, snap - land + 1);

    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source: 'Verzik webs', tick: snap - land + 1, effectiveDamage: damage }),
    );
  });

  it('releases a player the tick after a web is broken and skips the snap', () => {
    const trace = WEB_BREAK_RELEASE;
    const engine = setup({ tile: [...trace.tile] });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [{ tile: [...trace.tile], landTick: 1 }];

    const offset = 1 - trace.land;
    advance(engine, 1);
    advance(engine, trace.broken + offset - 1, [...trace.to]);
    const web = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8376)!;
    queuePlayerHit(engine, web, trace.broken + offset);
    advance(engine, trace.broken + offset, [...trace.to]);
    expect(engine.playerPosition).toEqual(trace.tile);
    advance(engine, trace.move + offset, [...trace.to]);
    expect(engine.playerPosition).toEqual(trace.to);
    advance(engine, 15);
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik webs')).toEqual([]);
  });

  it('keeps the bind with Aranea boots and blocks one snap every eight ticks', () => {
    const first: Coordinate = [23, 20];
    const second: Coordinate = [24, 20];
    const third: Coordinate = [25, 20];
    const engine = setup({ tile: first, roll: () => 0 });
    engine.setEquipment({ boots: 29806 });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [
      { tile: first, landTick: 1 },
      { tile: second, landTick: 5 },
      { tile: third, landTick: 9 },
    ];

    advance(engine, 1);
    advance(engine, 14, second);
    expect(engine.playerPosition).toEqual(first);
    advance(engine, 15, second);
    expect(engine.playerPosition).toEqual(second);
    advance(engine, 19, third);
    expect(engine.playerPosition).toEqual(third);
    advance(engine, 23);
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik webs')).toEqual([
      expect.objectContaining({ tick: 19, effectiveDamage: 26 }),
    ]);
  });

  it('jitters web launches by volley tick and shot, apart from the combat draws', () => {
    // The captures start each shot 0–10 cycles after the volley (WEB_DEATH_VOLLEY: 0, 2 and 4).
    const volley = (draw: number) => {
      const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => draw });
      const spin = approachWebSpin(engine);
      advance(engine, spin + 4);
      return cue(engine)
        .flatMap(({ projectiles }) => projectiles)
        .filter(({ spotAnimId }) => spotAnimId === 1601);
    };
    const low = volley(0.1);
    const high = volley(0.8);
    expect(low).toHaveLength(3);
    expect(low.map(({ target }) => target)).not.toEqual(high.map(({ target }) => target));
    const delays = low.map(({ startDelayCycles }) => startDelayCycles);
    expect(high.map(({ startDelayCycles }) => startDelayCycles)).toEqual(delays);
    for (const delay of delays) expect(delay).toBeGreaterThanOrEqual(0);
    for (const delay of delays) expect(delay).toBeLessThanOrEqual(10);
    expect(new Set(delays).size).toBeGreaterThan(1);
  });

  it('releases the last committed web volley on the lethal tick and lands it during the death form', () => {
    const observed = WEB_DEATH_VOLLEY;
    const rolls: number[] = [];
    const engine = setup({
      tile: [...observed.playerTile],
      mechanics: { infiniteHealth: true },
      roll: () => rolls.shift() ?? 0.4,
    });
    const spin = approachWebSpin(engine);
    const offset = spin - observed.spin;
    const defeat = observed.defeat + offset;
    advance(engine, defeat - 1);
    const boss = engine['worldState'].getNpc(BOSS)!;
    queuePlayerHit(engine, boss, defeat);
    // Draw the observed destinations from the ordered candidate list for this tile: one combat draw a
    // shot, none for the cosmetic launch delays.
    rolls.push(9.5 / 24, 10.5 / 23, 19.5 / 22);
    advance(engine, defeat);
    const shots = cue(engine)
      .flatMap(({ projectiles }) => projectiles)
      .filter(({ spotAnimId }) => spotAnimId === 1601);
    expect(shots.map(({ target, endDelayCycles }) => ({ target, endDelayCycles }))).toEqual(
      observed.shots.map(({ tile, endDelayCycles }) => ({ target: { kind: 'tile', position: tile }, endDelayCycles })),
    );
    advance(engine, defeat + 1);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toEqual([]);
    for (const { tile, endDelayCycles } of [...observed.shots].sort((a, b) => a.endDelayCycles - b.endDelayCycles)) {
      const landed = defeat + endDelayCycles / 30;
      advance(engine, landed);
      expect(engine.getState().npcs).toContainEqual(
        expect.objectContaining({ npcTypeId: VERZIK_DEATH_FORM_NPC_ID, spawnTick: observed.morph + offset }),
      );
      expect(engine.getState().npcs).toContainEqual(
        expect.objectContaining({ npcTypeId: 8376, position: tile, spawnTick: landed }),
      );
    }
    advance(engine, observed.end + offset);
    expect(engine.getState().npcs).toEqual([]);
  });

  it('resolves a bound web on its expiry tick during Verzik’s death form', () => {
    const trace = WEB_SNAP_AFTER_DEFEAT;
    const tile: Coordinate = [...trace.tile];
    const exit: Coordinate = [28, 23];
    const engine = setup({ tile, roll: () => (trace.damage - 26 + 0.5) / 30 });
    const encounter = engine['encounter'] as VerzikEncounter;
    const boss = engine['worldState'].getNpc(BOSS)!;
    boss.combat.nextActionTick = 100;
    encounter['webFlights'] = [{ tile, landTick: 1 }];
    const offset = 1 - trace.land;
    const defeat = trace.defeat + offset;
    const snap = trace.snap + offset;

    advance(engine, defeat - 1);
    boss.position = [29, 21];
    queuePlayerHit(engine, boss, defeat);
    advance(engine, trace.morph + offset, exit);
    expect(engine.playerPosition).toEqual(tile);
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ npcTypeId: VERZIK_DEATH_FORM_NPC_ID, spawnTick: trace.morph + offset }),
    );
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik webs')).toEqual([]);

    advance(engine, snap);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source: 'Verzik webs', tick: snap, effectiveDamage: trace.damage }),
    );
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'hitsplat_spawned', targetId: 'player', amount: trace.damage, tick: snap }),
    );
  });

  it('keeps the web recovery on enrage and morphs two ticks after a kill at the anchor', () => {
    const trace = PHASE_THREE_WEB_ANCHOR_MORPH;
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const offset = approachWebSpin(engine) - trace.spin;
    advance(engine, trace.enrage + offset - 1);
    engine.setBossHp(525);
    advance(engine, trace.enrage + offset);
    expect(engine.getState().npcs.some(({ id }) => id === VERZIK_TORNADO_ID)).toBe(true);
    advance(engine, trace.cast + offset - 1);
    expect(cue(engine)).toEqual([]);
    advance(engine, trace.cast + offset);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1593 }),
    );
    const boss = engine['worldState'].getNpc(BOSS)!;
    expect(boss.position).toEqual(trace.anchor);
    queuePlayerHit(engine, boss, trace.death + offset);
    advance(engine, trace.morph + offset - 1);
    expect(engine['worldState'].getNpc(BOSS)).toBe(boss);
    advance(engine, trace.morph + offset);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ npcTypeId: VERZIK_DEATH_FORM_NPC_ID }));
    advance(engine, trace.firstCanceledImpact + offset + 1);
    expect(engine.getDamageHistory().some(({ tick }) => tick >= trace.morph + offset)).toBe(false);
  });

  it.each(ENRAGE_AFTER_WEB_SPIN)('resets the rotation on enrage after the web spin in $run', (trace) => {
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const offset = beginWebSpin(engine, [29, 21], 1) - trace.spin;
    const enrage = trace.enrage + offset;
    advance(engine, enrage - 1);
    engine.setBossHp(525);

    const basics: number[] = [];
    for (let tick = enrage; tick < trace.yellow + offset; tick++) {
      advance(engine, tick);
      if (
        cue(engine).some(({ animations }) =>
          animations.some(({ actorId, clipId }) => actorId === BOSS && clipId === 'range'),
        )
      ) {
        basics.push(tick - offset);
      }
    }
    expect(basics).toEqual(trace.basics);
    advance(engine, trace.yellow + offset);
    expect(cue(engine).some(({ animations }) => animations.some(({ clipId }) => clipId === 'yellow'))).toBe(true);
  });

  it('keeps the attack due on the enrage tick when web recovery ends', () => {
    const trace = ENRAGE_ON_WEB_RECOVERY;
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const offset = beginWebSpin(engine) - trace.spin;
    const enrage = trace.enrage + offset;
    advance(engine, enrage - 1);
    engine.setBossHp(526);
    const boss = engine['worldState'].getNpc(BOSS)!;
    queuePlayerHit(engine, boss, enrage, 1);
    advance(engine, enrage);

    const attacks: number[] = [];
    for (let tick = enrage; tick <= trace.basics[2] + offset; tick++) {
      advance(engine, tick);
      if (cue(engine).some(({ animations }) => animations.some(({ actorId }) => actorId === BOSS))) {
        attacks.push(tick - offset);
      }
    }
    expect(attacks).toEqual(trace.basics);
  });

  /** Ticks from `from` through `to` on which Phase 3 Verzik starts an attack or special. */
  const bossAttacks = (engine: SimulationEngine, from: number, to: number) => {
    const ticks: number[] = [];
    for (let tick = from; tick <= to; tick++) {
      advance(engine, tick);
      if (cue(engine).some(({ animations }) => animations.some(({ actorId }) => actorId === BOSS))) ticks.push(tick);
    }
    return ticks;
  };

  it('keeps a normal attack due on the tick Enrage starts, then attacks five ticks later', () => {
    // Blert.io solo 73846f37-2aca-4c57-9458-4d75fe4615d7: an attack at t1159, the due ranged attack at
    // t1166 on the first-tornado tick, and the next at t1171.
    const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    advance(engine, CAPTURES.opening.first);
    engine.setBossHp(526);
    const boss = engine['worldState'].getNpc(BOSS)!;
    const enrage = boss.combat.nextActionTick;
    queuePlayerHit(engine, boss, enrage, 1);
    expect(bossAttacks(engine, CAPTURES.opening.first + 1, enrage + 5)).toEqual([enrage, enrage + 5]);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id: VERZIK_TORNADO_ID }));
  });

  it('restarts a five-tick timer when Enrage starts between attacks', () => {
    const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const enrage = CAPTURES.opening.first + 3;
    advance(engine, enrage - 1);
    engine.setBossHp(525);
    expect(bossAttacks(engine, enrage, enrage + 10)).toEqual([enrage + 5, enrage + 10]);
  });

  it.each([
    // Blert.io duo 6bf521d1-4d18-4fcb-b2e4-a0146b2dc165: yellows t488, tornadoes t508 (+20), attack t513.
    { enrageAt: 17, attacks: [22, 27] },
    { enrageAt: 20, attacks: [25, 30] },
    // Enrage on the recovery's last tick keeps the attack due on it.
    { enrageAt: 21, attacks: [21, 26] },
  ])('restarts the timer when Enrage starts at yellows +$enrageAt, once she can move', ({ enrageAt, attacks }) => {
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    prepareNextSpecial(engine, 'yellows');
    const yellow = CAPTURES.opening.first;
    advance(engine, yellow);
    expect(cue(engine).some(({ animations }) => animations.some(({ clipId }) => clipId === 'yellow'))).toBe(true);
    advance(engine, yellow + enrageAt - 1);
    engine.setBossHp(525);
    const ticks = bossAttacks(engine, yellow + enrageAt, yellow + attacks[1]);
    expect((engine['encounter'] as VerzikEncounter)['enraged']).toBe(true);
    expect(ticks.map((tick) => tick - yellow)).toEqual(attacks);
  });

  it('keeps the yellow recovery when Enrage starts during the charge', () => {
    const engine = setup({ tile: [32, 20], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    prepareNextSpecial(engine, 'yellows');
    const yellow = CAPTURES.opening.first;
    advance(engine, yellow + 9);
    engine.setBossHp(525);
    expect(bossAttacks(engine, yellow + 10, yellow + 26).map((tick) => tick - yellow)).toEqual([21, 26]);
  });

  it.each([
    'stay off',
    'arrive early',
    'arrive on impact',
    'step off on impact',
  ] as const)('resolves yellows through the special rotation when players %s', (movement) => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const specials = [];
    const isBasic = (clipId: string) => ['melee', 'range', 'magic'].includes(clipId);
    const first = CAPTURES.opening.first;
    let web = 0;
    let yellow = 0;
    let safeTile: Coordinate = SIDE;
    let green = 0;
    const protectedAtImpact = movement === 'arrive early' || movement === 'step off on impact';
    for (let t = 1; t < 205; t++) {
      const beforeMove = engine.playerPosition;
      let walk: Coordinate | undefined;
      if (yellow > 0 && movement !== 'stay off') {
        const onImpact = t === yellow + CAPTURES.specials.yellowImpact;
        const neighbor: Coordinate = [safeTile[0] + (safeTile[0] === 46 ? -1 : 1), safeTile[1]];
        walk =
          (movement === 'arrive on impact' && t < yellow + CAPTURES.specials.yellowImpact) ||
          (movement === 'step off on impact' && onImpact)
            ? neighbor
            : safeTile;
      }
      advance(engine, t, walk);
      if (yellow > 0 && t === yellow + CAPTURES.specials.yellowImpact && movement !== 'stay off') {
        expect(engine.playerPosition).toEqual(walk);
      }
      const events = cue(engine);
      if (yellow > 0 && t === yellow + CAPTURES.specials.yellowImpact) {
        expect(events.flatMap(({ graphics }) => graphics)).toEqual(
          protectedAtImpact
            ? [
                {
                  ...PHASE_THREE_IMPACT_GRAPHICS.yellow,
                  target: { kind: 'attached', actorId: 'player' },
                  delayCycles: 0,
                },
              ]
            : [
                {
                  ...PHASE_THREE_IMPACT_GRAPHICS.yellowHit,
                  target: { kind: 'attached', actorId: 'player' },
                  delayCycles: 0,
                },
              ],
        );
      }
      if (t === first) expect(events[0]?.animations[0].clipId).toBe('magic');
      if (t === CAPTURES.opening.firstNylo) {
        expect(engine.getState().npcs.some(({ npcTypeId }) => npcTypeId === 8382)).toBe(true);
        specials.push('nylo');
      }
      if (events.some((event) => event.animations.some(({ clipId }) => clipId === 'web')) && !web) {
        web = t;
        specials.push('web');
      }
      if (t === web + CAPTURES.specials.webHold && web > 0) {
        expect(events.some((event) => event.animations.some(({ clipId }) => isBasic(clipId)))).toBe(true);
      }
      const blast = events.find((event) => event.projectiles.some(({ spotAnimId }) => spotAnimId === 1596));
      if (blast) {
        yellow = t;
        specials.push('yellow');
        const target = blast.graphics[0]?.target;
        expect(target?.kind).toBe('tile');
        expect(blast.projectiles).toHaveLength(1);
        expect(blast.graphics.map((graphic) => graphic.target)).toEqual([target, target, target, target, target]);
        if (target?.kind === 'tile') {
          safeTile = target.position;
          const boss = engine.getState().npcs.find(({ id }) => id === BOSS)!;
          const [x, y] = boss.position;
          const [px, py] = safeTile;
          expect(Math.max(x - px, px - x - boss.size + 1, y - py, py - y - boss.size + 1)).toBeGreaterThanOrEqual(2);
          expect(Math.max(Math.abs(beforeMove[0] - px), Math.abs(beforeMove[1] - py))).toBeGreaterThanOrEqual(2);
        }
      }
      if (t === yellow + CAPTURES.specials.yellowHold && yellow > 0) {
        expect(events.some((event) => event.animations.some(({ clipId }) => isBasic(clipId)))).toBe(true);
      }
      if (events.some((event) => event.projectiles.some(({ spotAnimId }) => spotAnimId === 1598))) {
        green = t;
        specials.push('green');
        break;
      }
    }
    expect(specials).toEqual(['nylo', 'web', 'yellow', 'green']);
    advance(engine, green + CAPTURES.specials.greenImpact);
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toContainEqual({
      ...PHASE_THREE_IMPACT_GRAPHICS.green,
      target: { kind: 'attached', actorId: 'player' },
      delayCycles: 0,
    });
    const hits = engine.getDamageHistory();
    expect(hits.filter(({ source }) => source === 'Verzik power blast').map(({ tick }) => tick)).toEqual(
      protectedAtImpact ? [] : [yellow + CAPTURES.specials.yellowImpact],
    );
    expect(hits).toContainEqual(
      expect.objectContaining({ tick: green + CAPTURES.specials.greenImpact, baseDamage: 74 }),
    );
  });

  it('accepts committed hits on the yellow windup tick and becomes vulnerable again after impact', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const boss = engine['worldState'].getNpc(BOSS)!;
    prepareNextSpecial(engine, 'yellows');

    const trace = YELLOW_DAMAGE_WINDOW;
    const windup = CAPTURES.opening.first;
    const hp = boss.vitals.hp;
    advance(engine, windup + trace.swing - trace.windup);
    for (const damage of trace.hits) queuePlayerHit(engine, boss, windup, damage);
    advance(engine, windup);
    expect(cue(engine).flatMap(({ animations }) => animations)).toContainEqual(
      expect.objectContaining({ clipId: 'yellow' }),
    );
    const hpAfterWindup = hp - trace.hits.reduce((sum, damage) => sum + damage, 0);
    expect(boss.vitals.hp).toBe(hpAfterWindup);

    const damage = 20;
    queuePlayerHit(engine, boss, windup + 1, damage);
    queuePlayerHit(engine, boss, windup + CAPTURES.specials.yellowImpact, damage);
    queuePlayerHit(engine, boss, windup + trace.release, damage);
    advance(engine, windup + 1);
    expect(boss.vitals.hp).toBe(hpAfterWindup);
    advance(engine, windup + CAPTURES.specials.yellowImpact);
    expect(boss.vitals.hp).toBe(hpAfterWindup);
    advance(engine, windup + trace.release);
    expect(boss.vitals.hp).toBe(hpAfterWindup - damage);
  });

  it.each([false, true])('requires a fresh attack as yellows land (clicked=%s)', (clickedOnImpact) => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    engine.setEquipment({ weapon: 22325 });
    const boss = engine['worldState'].getNpc(BOSS)!;
    prepareNextSpecial(engine, 'yellows');

    const trace = YELLOW_ATTACK_OPENING;
    const windup = CAPTURES.opening.first;
    const impact = windup + trace.swing - trace.windup;
    const playerAttacked = () =>
      engine.getLastTickEvents().some((event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'player');

    for (const tick of [windup, windup + 1, impact - 1]) {
      advance(engine, tick - 1);
      engine.applyAction({ type: 'attackTarget', targetId: BOSS });
      advance(engine, tick);
      expect(isNpcTargetable(boss, tick)).toBe(true);
      expect(playerAttacked()).toBe(false);
      expect(engine.getAttackTarget()).toBeNull();
    }

    if (clickedOnImpact) engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, impact);
    expect(playerAttacked()).toBe(clickedOnImpact);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: impact, source: 'Verzik power blast' }),
    );

    const hit = windup + trace.hit - trace.windup;
    advance(engine, hit);
    expect(engine.getDamageHistory().some(({ tick, targetId }) => tick === hit && targetId === BOSS)).toBe(
      clickedOnImpact,
    );
  });

  it('keeps the tornado dangerous on a yellow tile that protects against the blast', () => {
    const trace = YELLOW_TORNADO_CONTACT;
    // The captured pool is candidate 144 of 496 on the open test floor.
    const engine = setup({ start: 'enrage', tile: [...trace.playerBeforeWindup], roll: () => 143.5 / 496 });
    const world = engine['worldState'];
    const boss = world.getNpc(BOSS)!;
    const player = world.getPlayer()!;
    const tornado = world.getNpc(VERZIK_TORNADO_ID)!;
    boss.position = [...trace.bossTile];
    boss.combat.nextActionTick = 1;
    tornado.position = [...trace.tornadoBeforeWindup];
    engine.setBossHp(trace.bossHp);
    player.vitals.hp = player.stats.hitpoints.current = trace.playerHp;
    prepareNextSpecial(engine, 'yellows');

    for (const [offset, tile] of trace.routeToPool.entries()) {
      advance(engine, 1 + offset, [...tile]);
      expect(player.position).toEqual(tile);
    }
    const impact = 1 + CAPTURES.specials.yellowImpact;
    advance(engine, impact - 1);
    expect(tornado.position).toEqual(trace.pool);
    expect(player.position).toEqual(trace.pool);
    advance(engine, impact, [...trace.stepOff]);

    expect(player.position).toEqual(trace.stepOff);
    expect(player.vitals.hp).toBe(trace.playerHpAfter);
    expect(boss.vitals.hp).toBe(trace.bossHpAfter);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({
        tick: impact,
        source: 'Verzik tornado',
        effectiveDamage: trace.playerHp - trace.playerHpAfter,
      }),
    ]);
    expect(cue(engine).flatMap(({ graphics }) => graphics.map(({ spotAnimId }) => spotAnimId))).toEqual([
      PHASE_THREE_IMPACT_GRAPHICS.yellow.spotAnimId,
      PHASE_THREE_IMPACT_GRAPHICS.tornado.spotAnimId,
    ]);
  });

  it.each([
    { name: 'the recorded off-pool hit', hp: YELLOW_BLAST_HIT.hp, eatOffset: undefined, endingHp: 0 },
    { name: 'food on the landing tick', hp: 12, eatOffset: 0, endingHp: 22 },
    { name: 'food one tick early', hp: 12, eatOffset: -1, endingHp: 0 },
  ])('resolves yellow blast damage for $name', ({ hp, eatOffset, endingHp }) => {
    const trace = YELLOW_BLAST_HIT;
    const engine = setup({ tile: [...trace.tile], roll: () => 0.9999 });
    prepareNextSpecial(engine, 'yellows');
    const player = engine['worldState'].getPlayer()!;
    player.vitals.hp = player.stats.hitpoints.current = hp;
    const windup = CAPTURES.opening.first;
    const impact = windup + trace.impact - trace.windup;
    advance(engine, windup);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1596, startDelayCycles: 261, endDelayCycles: 405 }),
    );
    if (eatOffset !== undefined) {
      advance(engine, impact + eatOffset - 1);
      engine.setInventory([{ id: 13441 }]); // Anglerfish.
      engine.queueItemAction(0);
    }
    advance(engine, impact - 1);
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toEqual([]);
    advance(engine, impact);
    expect(player.vitals.hp).toBe(endingHp);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({
        tick: impact,
        // The engine caps the full roll at the previous tick's HP (its tick-eat cap).
        baseDamage: 80,
        effectiveDamage: eatOffset === undefined ? trace.splat : eatOffset === 0 ? hp : hp + 22,
        source: 'Verzik power blast',
      }),
    ]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'yellow', position: trace.tile }),
    );
  });

  it.each([
    [0, 50],
    [0.9999, 80],
  ])('rolls an uncovered yellow blast in 50–80 (draw %s deals %s)', (roll, damage) => {
    // Blert.io: the 14 uncovered Normal Mode exposures starting at 70 HP or more all lost 50–78.
    const trace = YELLOW_BLAST_HIT;
    const engine = setup({ tile: [...trace.tile], roll: () => roll });
    prepareNextSpecial(engine, 'yellows');
    const impact = CAPTURES.opening.first + trace.impact - trace.windup;
    advance(engine, impact);
    expect(engine.getDamageHistory().filter(({ source }) => source === 'Verzik power blast')).toEqual([
      expect.objectContaining({ tick: impact, effectiveDamage: damage }),
    ]);
  });

  it('rebuilds the opening practice wave from its seeds and clears it on a fresh run', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      mechanics: { [VERZIK_START_KEY]: 'phase-two-combat' },
      startPos: [36, 25],
      combatSeed: 7,
    });
    const run = engine.getRunConfig();
    const seeds = { openingNylocas: 3, openingLayout: 1 };
    engine.reset([36, 25], { ...run, encounter: { ...run.encounter, seeds } });
    expect(engine.getRunConfig().encounter.seeds).toEqual(seeds);
    const rebuilt = createSimulationEngineFromRunConfig(engine.getRunConfig(), null)!;
    advance(engine, 3);
    advance(rebuilt, 3);
    expect(rebuilt.getState().npcs).toEqual(engine.getState().npcs);
    expect(engine.getState().npcs.map((npc) => npc.position)).toEqual(
      expect.arrayContaining([
        [21, 27],
        [40, 27],
        [31, 32],
      ]),
    );
    engine.reset([36, 25]);
    expect(engine.getRunConfig().encounter.seeds).toEqual({});
    engine.reset([36, 25], run);
    advance(engine, 3);
    expect(engine.getState().npcs).toHaveLength(2);
  });

  it('keeps the practice layout for the first purple turn after ordinary turns and rebuilds it from the run seed', () => {
    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      enableIntro: false,
      mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true },
      startPos: [36, 25],
      combatSeed: 7,
    });
    const run = engine.getRunConfig();
    const seeds = { openingNylocas: 3, openingLayout: 1, openingPurpleTurn: 3 };
    engine.reset([36, 25], { ...run, encounter: { ...run.encounter, seeds } });
    expect(engine.getRunConfig().encounter.seeds).toEqual(seeds);
    const rebuilt = createSimulationEngineFromRunConfig(engine.getRunConfig(), null)!;
    for (const attempt of [engine, rebuilt]) {
      advance(attempt, 10, [36, 25]);
      expect(attempt.getState().npcs).toHaveLength(1);
      advance(attempt, 11, [36, 25]);
      expect(attempt.getState().npcs.map((npc) => npc.position)).toEqual(
        expect.arrayContaining([
          [21, 27],
          [40, 27],
          [31, 32],
        ]),
      );
      advance(attempt, 15);
      expect(attempt.getState().npcs.filter((npc) => npc.spawnTick === 15)).toHaveLength(0);
    }
    expect(engine.getState().npcs).toEqual(rebuilt.getState().npcs);
  });

  it.each(NYLO_NORTH_SPAWN.npcTypeIds)('spawns solo Nylocas %s on the north tile', (npcTypeId) => {
    const engine = setup({
      tile: [32, 29],
      mechanics: { infiniteHealth: true },
      roll: () => (npcTypeId - 8381 + 0.5) / 3,
    });
    const spawn = CAPTURES.opening.firstNylo;
    advance(engine, spawn);
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ npcTypeId, position: NYLO_NORTH_SPAWN.position, spawnTick: spawn }),
    );
  });

  it.each(SOLO_GREEN_REDEMPTION)('matches the green ball and Redemption landing in $run', (capture) => {
    const engine = setup({ tile: [32, 20] });
    prepareNextSpecial(engine, 'green');
    const player = engine['worldState'].getPlayer()!;
    player.stats.hitpoints.current = player.vitals.hp = capture.windupHp;
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1598 }),
    );

    const impact = windup + capture.impact - capture.windup;
    advance(engine, impact - 1);
    player.stats.hitpoints.current = player.vitals.hp = capture.hpBeforeImpact;
    engine.setInventory([{ id: 22081 }]); // Locator orb.
    engine.queueProtectionPrayer(PrayerType.Redemption);
    engine.queueItemAction(0);
    advance(engine, impact);

    expect(player.vitals.hp).toBe(capture.hpAfterImpact);
    expect(player.prayerState.points).toBe(0);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: impact, baseDamage: 74, effectiveDamage: capture.hpBeforeImpact }),
    );
  });

  it.each([
    { action: 'using the locator orb early', offset: -1, itemId: 22081, damage: 25 },
    { action: 'eating on impact', offset: 0, itemId: 13441, damage: 23 },
  ])('makes an under-healed green ball lethal when $action', ({ offset, itemId, damage }) => {
    const engine = setup({ tile: [32, 20] });
    prepareNextSpecial(engine, 'green');
    const player = engine['worldState'].getPlayer()!;
    player.stats.hitpoints.current = player.vitals.hp = 15;
    const impact = CAPTURES.opening.first + CAPTURES.specials.greenImpact;
    advance(engine, impact + offset - 1);
    player.stats.hitpoints.current = player.vitals.hp = 1;
    engine.setInventory([{ id: itemId }]);
    engine.queueProtectionPrayer(PrayerType.Redemption);
    engine.queueItemAction(0);
    advance(engine, impact);

    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: impact, baseDamage: 74, effectiveDamage: damage }),
    );
    expect(player.vitals.hp).toBe(0);
  });

  it('matches the green ball splat when the recorder has 38 HP', () => {
    const engine = setup({ tile: [32, 20] });
    prepareNextSpecial(engine, 'green');
    const player = engine['worldState'].getPlayer()!;
    player.stats.hitpoints.current = player.vitals.hp = GREEN_BALL_LETHAL.playerHp;
    advance(engine, CAPTURES.opening.first + GREEN_BALL_LETHAL.impact - GREEN_BALL_LETHAL.windup);
    expect(player.vitals.hp).toBe(0);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ baseDamage: 74, effectiveDamage: GREEN_BALL_LETHAL.splat }),
    );
  });

  it('matches a tanked green ball and its positioned impact event', () => {
    const capture = VERZIK_GREEN_HIT_AUDIO;
    const engine = setup({ tile: [...capture.tile] });
    prepareNextSpecial(engine, 'green');
    const player = engine['worldState'].getPlayer()!;
    player.stats.hitpoints.current = player.vitals.hp = capture.hpBefore;
    const windup = CAPTURES.opening.first;
    const impact = windup + capture.tick - capture.windup;
    engine.queueProtectionPrayer(PrayerType.ProtectMagic);

    advance(engine, windup);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1598, startDelayCycles: 62, endDelayCycles: 242 }),
    );
    advance(engine, impact - 1);
    expect(player.vitals.hp).toBe(capture.hpBefore);
    advance(engine, impact);
    expect(player.vitals.hp).toBe(capture.hpAfter);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'hit_applied',
        targetId: player.id,
        targetPosition: capture.tile,
        attackKind: 'typeless',
        damage: capture.damage,
        accurate: true,
        prayedCorrectly: null,
      }),
    );
  });

  it.each(TORNADO_PURSUIT_CAPTURE)('steps from $from to $to while chasing $target', ({ from, target, to }) => {
    const engine = setup({ tile: [...target] });
    const tornado = createVerzikNpc({
      id: VERZIK_TORNADO_ID,
      npcTypeId: 8386,
      position: [...from],
      size: 1,
      hp: 1,
      tick: 0,
    });
    engine['worldState'].registerNpc(tornado);
    advance(engine, 1);
    expect(tornado.position).toEqual(to);
  });

  describe('tornado spawns during the web spin', () => {
    // Blert.io: no Normal Mode spawn lands inside her footprint during the spin (0/151 first, 0/11
    // replacements; Hard Mode 0/294 and 0/76), against 138/472 and 25/142 outside it.
    // af3ca82d-3348-4284-867d-89a98db89c18 t1045 (+26) spawns just outside, at (36,27), while
    // 9d0c65db-f4a7-48d8-be67-e0c506c219e7 t354 (+32) spawns inside, at (30,24), with her still at (29,21).
    const inFootprint = ([x, y]: Coordinate) => x >= 29 && x <= 35 && y >= 21 && y <= 27;
    // The draw that picks `tile` from the whole band, in the sampler's column-major order.
    const drawFor = (player: Coordinate, respawn: boolean, pick: (tile: Coordinate) => boolean) => {
      const [minimum, maximum] = respawn ? [3, 5] : [2, 8];
      const band: Coordinate[] = [];
      for (let x = player[0] - maximum; x <= player[0] + maximum; x++) {
        for (let y = player[1] - maximum; y <= player[1] + maximum; y++) {
          if (chebyshevDistance([x, y], player) >= minimum && isWalkableTile(x, y)) band.push([x, y]);
        }
      }
      const index = band.findIndex(pick);
      expect(index).toBeGreaterThanOrEqual(0);
      return { draw: (index + 0.5) / band.length, tile: band[index] };
    };
    const PLAYER: Coordinate = [32, 20];
    const spawnAt = ({
      elapsed,
      respawn,
      from = [29, 21],
    }: {
      elapsed: number;
      respawn: boolean;
      from?: Coordinate;
    }) => {
      const start = (roll: () => number) => {
        const engine = setup({ tile: PLAYER, mechanics: { infiniteHealth: true }, roll });
        engine['worldState'].getNpc(BOSS)!.position = [...from];
        prepareNextSpecial(engine, 'webs');
        return engine;
      };
      // The same run up to the spawn tick, so the spin tick is known before it comes.
      const spin = approachWebSpin(start(() => 0.4));
      let random = 0.4;
      const engine = start(() => random);
      const encounter = engine['encounter'] as VerzikEncounter;
      const tick = spin + elapsed;
      advance(engine, tick - 1, PLAYER);
      const boss = engine['worldState'].getNpc(BOSS)!;
      const before = [...boss.position];
      expect(inFootprint(PLAYER)).toBe(false);
      if (respawn) {
        encounter['enraged'] = true;
        encounter['players'].of('player').tornadoRespawnAt = tick;
      } else {
        boss.vitals.hp = 525;
      }
      const { draw, tile } = drawFor(PLAYER, respawn, inFootprint);
      random = draw;
      advance(engine, tick, PLAYER);
      const spinning = cue(engine).some(({ animations }) => animations.some(({ clipId }) => clipId === 'web'));
      expect(spinning).toBe(elapsed === 0);
      const tornado = engine['worldState'].getNpc(VERZIK_TORNADO_ID)!;
      expect(tornado.spawnTick).toBe(tick);
      return { position: tornado.position, interior: tile, before, after: [...boss.position] };
    };

    it.each([
      { name: 'an opening', respawn: false, elapsed: 0 },
      { name: 'a replacement', respawn: true, elapsed: 0 },
      { name: 'an opening', respawn: false, elapsed: 29 },
      { name: 'a replacement', respawn: true, elapsed: 29 },
    ])('keeps $name spawn out of her footprint $elapsed ticks into the spin', ({ respawn, elapsed }) => {
      // On +0 the spawn comes in her turn before the spin starts, with her already at the anchor.
      const { position, before, after } = spawnAt({ elapsed, respawn });
      expect(before).toEqual([29, 21]);
      expect(after).toEqual([29, 21]);
      expect(inFootprint(position)).toBe(false);
    });

    it.each([
      { name: 'an opening', respawn: false },
      { name: 'a replacement', respawn: true },
    ])('lets $name spawn inside the anchor footprint on her last walking step', ({ respawn }) => {
      // She arrives at the anchor this tick and spins on the next, so nothing is locked yet.
      const { position, interior, before, after } = spawnAt({ elapsed: -1, respawn, from: [30, 22] });
      expect(before).toEqual([30, 22]);
      expect(after).toEqual([29, 21]);
      expect(position).toEqual(interior);
    });

    it.each([
      { name: 'an opening', respawn: false },
      { name: 'a replacement', respawn: true },
    ])('lets $name spawn inside her footprint again from +30 (inferred boundary)', ({ respawn }) => {
      const { position, interior, after } = spawnAt({ elapsed: 30, respawn });
      expect(after).toEqual([29, 21]);
      expect(position).toEqual(interior);
    });
  });

  const registerTornado = (engine: SimulationEngine, position: Coordinate) => {
    const tornado = createVerzikNpc({ id: VERZIK_TORNADO_ID, npcTypeId: 8386, position, size: 1, hp: 1, tick: 0 });
    engine['worldState'].registerNpc(tornado);
    (engine['encounter'] as VerzikEncounter)['players'].of('player').tornadoMovesAt = 0;
    return tornado;
  };

  it('walks a tornado straight through her footprint during the web spin', () => {
    // Solo ff196fc1-fefe-4c13-8656-67d28890e2e2 t1158–1165: Verzik spins at (29,21) and the player's
    // pre-move tile at t1159 is (36,24). The recorded tornado goes (32,20), (33,21), (34,22), then
    // (34,23), (34,24), (34,25), (33,26), (32,27) as the player moves on. This test holds the player at
    // (36,24): its first two steps are the observed prefix into her footprint, and (35,23) is a
    // synthetic continuation toward the fixed player.
    const player: Coordinate = [36, 24];
    const engine = setup({ tile: player, mechanics: { infiniteHealth: true } });
    const spin = beginWebSpin(engine);
    advance(engine, spin + 4, player);
    const tornado = registerTornado(engine, [32, 20]);
    const path: Coordinate[] = [];
    for (let tick = spin + 5; tick <= spin + 7; tick++) {
      advance(engine, tick, player);
      path.push([...tornado.position]);
    }
    expect(engine['worldState'].getNpc(BOSS)!.position).toEqual([29, 21]);
    expect(path).toEqual([
      [33, 21],
      [34, 22],
      [35, 23],
    ]);
  });

  it('steers a tornado at the pre-push tile on the web spin push tick', () => {
    // 841b47a8-751c-41e4-aa9a-7c954fc1e914 t738: the spin pushes the player from (29,26) to (28,24),
    // and the tornado steps from (31,27) to (30,27), toward (29,26), not to (30,26).
    const inside: Coordinate = [29, 26];
    const probe = setup({ tile: inside, mechanics: { infiniteHealth: true } });
    const spin = beginWebSpin(probe);
    const engine = setup({ tile: inside, mechanics: { infiniteHealth: true } });
    const boss = engine['worldState'].getNpc(BOSS)!;
    boss.position = [29, 21];
    prepareNextSpecial(engine, 'webs');
    advance(engine, spin - 1, inside);
    const tornado = registerTornado(engine, [31, 27]);
    advance(engine, spin, inside);
    expect(cue(engine).some(({ animations }) => animations.some(({ clipId }) => clipId === 'web'))).toBe(true);
    expect(engine.playerPosition).toEqual([28, 24]);
    expect(tornado.position).toEqual([30, 27]);
  });

  it('can spawn an opening tornado eight tiles from the pre-move tile', () => {
    const capture = SOLO_TORNADO_OUTER_SPAWN;
    // Choose the sixth candidate on the west edge of the open test arena. The room's north edge, y34,
    // cuts the two northmost rows of the 17×17 square.
    const engine = setup({ tile: [...capture.playerBefore], roll: () => 5.5 / (17 * 15 - 9) });
    engine.setBossHp(525);
    advance(engine, 1, [...capture.playerAfter]);
    expect(engine.playerPosition).toEqual(capture.playerAfter);
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ id: VERZIK_TORNADO_ID, position: capture.position }),
    );
  });

  it('spawns the tornado at 20%, heals on true-tile contact and respawns 16 ticks later', () => {
    // Start far enough away to observe the first basic before tornado contact.
    const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => 0 });
    engine.setBossHp(526);
    advance(engine, 1);
    expect(engine.getState().npcs.some(({ id }) => id === VERZIK_TORNADO_ID)).toBe(false);
    engine.setBossHp(525);
    advance(engine, 2);
    const yell = expect.objectContaining({
      type: 'overhead_text',
      anchor: { kind: 'actor', actorId: BOSS },
      overheadText: "I'm not finished with you just yet!",
    });
    expect(engine.getLastTickEvents()).toContainEqual(yell);
    const tornado = () => engine.getState().npcs.find(({ id }) => id === VERZIK_TORNADO_ID);
    const firstPosition = tornado()!.position;
    const initialDistance = Math.max(Math.abs(firstPosition[0] - SIDE[0]), Math.abs(firstPosition[1] - SIDE[1]));
    expect(initialDistance).toBeGreaterThanOrEqual(2);
    expect(initialDistance).toBeLessThanOrEqual(8);
    advance(engine, 3);
    expect(engine.getLastTickEvents()).not.toContainEqual(yell);
    expect(tornado()?.position).not.toEqual(firstPosition);
    advance(engine, 6);
    expect(cue(engine)).toEqual([]);
    advance(engine, 7);
    expect(cue(engine).flatMap(({ animations }) => animations)).toContainEqual(
      expect.objectContaining({ actorId: BOSS }),
    );
    const contactTick = () => engine.getDamageHistory().find(({ source }) => source === 'Verzik tornado')?.tick;
    for (let t = 8; t < 30 && contactTick() === undefined; t++) advance(engine, t);
    const contact = contactTick();
    expect(contact).toBeDefined();
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ overheadText: "I'm healing Verzik!", overheadTextPlugin: 'tobMistakes' }),
    );
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toContainEqual({
      ...PHASE_THREE_IMPACT_GRAPHICS.tornado,
      target: { kind: 'attached', actorId: 'player' },
      delayCycles: 0,
    });
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: contact, baseDamage: CAPTURES.tornado.hit }),
    );
    expect(engine.getState().npcs.find(({ id }) => id === BOSS)?.hp).toBe(525 + CAPTURES.tornado.heal);
    advance(engine, contact! + CAPTURES.tornado.respawn - 1);
    expect(engine.getState().npcs.some(({ id }) => id === VERZIK_TORNADO_ID)).toBe(false);
    const respawn = contact! + CAPTURES.tornado.respawn;
    advance(engine, respawn);
    expect(engine.getLastTickEvents()).not.toContainEqual(yell);
    const respawnPosition = tornado()!.position;
    const respawnDistance = Math.max(Math.abs(respawnPosition[0] - SIDE[0]), Math.abs(respawnPosition[1] - SIDE[1]));
    expect(respawnDistance).toBeGreaterThanOrEqual(3);
    expect(respawnDistance).toBeLessThanOrEqual(5);
    advance(engine, respawn + CAPTURES.tornado.respawnFirstStep - 1);
    expect(tornado()?.position).toEqual(respawnPosition);
    advance(engine, respawn + CAPTURES.tornado.respawnFirstStep);
    expect(tornado()?.position).not.toEqual(respawnPosition);
  });

  it('finishes a pending basic after death, plays the death sound and displays the death form for six ticks', () => {
    const engine = setup();
    advance(engine, CAPTURES.opening.first);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1594);
    const splat = CAPTURES.opening.first + 4;
    const death = splat - (PHASE_THREE_FLIGHT_AFTER_DEATH.splats[0] - PHASE_THREE_FLIGHT_AFTER_DEATH.death);
    advance(engine, death - 1);
    queuePlayerHit(engine, engine['worldState'].getNpc(BOSS)!, death);
    advance(engine, death);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: VERZIK_DEATH_SOUND_EVENT,
        position: [29, 23],
      }),
    );
    // She never stepped, so the bat comes two ticks after the kill.
    const morph = death + 2;
    advance(engine, morph - 1);
    expect(engine.getState().npcs[0].npcTypeId).toBe(8374);
    advance(engine, morph);
    expect(engine.getState().npcs).toEqual([
      expect.objectContaining({ npcTypeId: VERZIK_DEATH_FORM_NPC_ID, position: [31, 25] }),
    ]);
    advance(engine, morph + 5);
    expect(engine.getState().encounterOutcome.phase).toBe('resolving');
    advance(engine, morph + 6);
    expect(engine.getDamageHistory().filter(({ targetId }) => targetId === 'player')).toEqual([
      expect.objectContaining({ tick: splat, attackType: 'magic' }),
    ]);
    expect(engine.getState().npcs).toEqual([]);
    expect(engine.getState().encounterOutcome.phase).toBe('victory');
  });

  describe('death morph timing', () => {
    /** Kills Verzik with a hit landing on `death` and returns the bat's spawn tick and tile. */
    const killOn = (engine: SimulationEngine, death: number) => {
      const boss = engine['worldState'].getNpc(BOSS)!;
      queuePlayerHit(engine, boss, death);
      for (let tick = engine.currentTick + 1; tick <= death + 8; tick++) {
        advance(engine, tick);
        const bat = engine.getState().npcs.find(({ npcTypeId }) => npcTypeId === VERZIK_DEATH_FORM_NPC_ID);
        if (bat) return { tick, position: bat.position, bossTile: boss.position };
      }
      return expect.fail('Expected the death form');
    };
    /** Advances to `last`, returning the ticks on which Verzik stepped. */
    const steps = (engine: SimulationEngine, last: number) => {
      const boss = engine['worldState'].getNpc(BOSS)!;
      const moved: number[] = [];
      while (engine.currentTick < last) {
        const before = boss.position;
        advance(engine, engine.currentTick + 1);
        if (boss.position !== before && String(boss.position) !== String(before)) moved.push(engine.currentTick);
      }
      return moved;
    };

    it('morphs two ticks after a kill when she has stood still, away from the web anchor', () => {
      // Blert.io solo 67ecdab6-1b6e-4d53-8985-58273a0e801a: Verzik at (28,22) casts at t1326, dies on
      // t1327 and morphs at t1329.
      const engine = setup({ tile: SIDE, mechanics: { infiniteHealth: true }, roll: () => 0.9 });
      expect(steps(engine, 10)).toEqual([]);
      const { tick, position, bossTile } = killOn(engine, 12);
      expect(tick).toBe(14);
      expect(position).toEqual([bossTile[0] + 2, bossTile[1] + 2]);
    });

    it.each([
      // tob-normal-mage-packet-data-1.txt: last step t2787, death t2788, bat t2792.
      [1, 4],
      [2, 3],
    ])('morphs five ticks after her last step, %i tick(s) before the kill', (sinceStep, afterDeath) => {
      const approach = () => setup({ tile: [41, 20], mechanics: { infiniteHealth: true }, roll: () => 0.9 });
      // A first run finds her last step on the approach; a second kills her `sinceStep` ticks after it.
      const last = steps(approach(), 20).at(-1)!;
      expect(last).toBeGreaterThan(CAPTURES.opening.first);
      const engine = approach();
      const death = last + sinceStep;
      expect(steps(engine, death - 1).at(-1)).toBe(last);
      expect(killOn(engine, death).tick).toBe(death + afterDeath);
    });
  });

  it('clears pending basic damage and the tornado when Verzik morphs', () => {
    const engine = setup({ tile: [41, 20] });
    const observed = PHASE_THREE_DEATH_MORPH;
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    const flight = cue(engine)[0]?.projectiles[0];
    const splat = windup + observed.canceledImpact - observed.cast;
    const morph = splat - (observed.canceledImpact - observed.morph);
    expect(Math.ceil(flight!.endDelayCycles / 30)).toBe(splat - windup);
    const death = morph - (observed.morph - observed.death);
    advance(engine, death - 1);
    engine['worldState'].registerNpc(
      createVerzikNpc({
        id: VERZIK_TORNADO_ID,
        npcTypeId: 8386,
        position: [39, 30],
        size: 1,
        hp: 1,
        tick: engine.currentTick,
      }),
    );
    // An ordinary kill lands in her turn, before her step: she last stepped on the cast tick.
    queuePlayerHit(engine, engine['worldState'].getNpc(BOSS)!, death);
    advance(engine, morph - 1);
    expect(engine.getState().npcs.some(({ id }) => id === VERZIK_TORNADO_ID)).toBe(true);
    advance(engine, morph);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: VERZIK_DEATH_FORM_NPC_ID })]);
    advance(engine, splat);
    expect(engine.getDamageHistory().filter(({ targetId }) => targetId === 'player')).toEqual([]);
  });
});

describe('Verzik Phase 2 combat', () => {
  it('jumps a live P2 to 918 HP and starts the ordinary reds sequence with the current supplies', () => {
    const engine = setup({ start: 'phase-two-entry', tile: [35, 26], roll: () => 0.9 });
    advance(engine, 16);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1583);

    const player = engine['worldState'].getPlayer()!;
    engine.setEquipment({ weapon: 22325 });
    engine.setInventory([{ id: 6685 }]);
    player.specialAttack.energy = 40;
    engine.applyAction({
      type: 'encounterCommand',
      command: { encounter: 'verzik', type: 'jump-to-phase', phase: 'reds' },
    });
    advance(engine, 17);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, hp: 918, maxHp: 2625 })]);
    expect(engine.getEncounterSnapshot()).toMatchObject({ state: { stage: 2.5 } });
    advance(engine, 18);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('reds');
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ npcTypeId: 8385, spawnTick: 18 }));
    expect(engine.getDamageHistory()).toEqual([]);
    expect(player.equipment.weapon).toBe(22325);
    expect(engine.getState().inventory[0]?.id).toBe(6685);
    expect(player.specialAttack.energy).toBe(40);
  });

  it.each([
    { start: 'phase-two-entry', initialHp: undefined },
    { start: 'phase-two-combat', initialHp: 918 },
    { start: 'phase-three', initialHp: 640 },
  ])('replaces $start with an active full-health P3 at once', ({ start, initialHp }) => {
    const engine = setup({ start, tile: [35, 26] });
    advance(engine, 6);
    if (initialHp !== undefined) engine.applyAction({ type: 'setBossHp', hp: initialHp });
    const jump = { encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' } as const;
    expect(engine.queueEncounterCommand(jump)).toBe(true);
    const said: string[] = [];
    const clips: string[] = [];
    const record = () => {
      for (const event of engine.getLastTickEvents()) {
        if (event.type === 'overhead_text' && event.overheadText) said.push(String(event.overheadText));
      }
      clips.push(...cue(engine).flatMap(({ animations }) => animations.map(({ clipId }) => clipId)));
    };
    advance(engine, 7);
    record();
    expect(engine.getState().npcs).toEqual([
      expect.objectContaining({ npcTypeId: 8374, hp: 2625, maxHp: 2625, spawnTick: 7 }),
    ]);
    expect(isNpcTargetable(engine['worldState'].getNpc(BOSS)!, 7)).toBe(true);
    for (let tick = 8; tick <= 12; tick++) {
      advance(engine, tick);
      record();
      expect(engine.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toEqual([8374]);
    }
    expect(clips).toEqual([]);
    expect(said).not.toContain('Behold my true nature!');
    expect(firstBossClip(engine, 13).tick).toBe(13);
  });

  it('restarts the P3 opener on a repeated P3 jump', () => {
    const engine = setup({ start: 'phase-three', tile: [32, 20], mechanics: { infiniteHealth: true } });
    const jump = { encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' } as const;
    advance(engine, 3);
    engine.queueEncounterCommand(jump);
    advance(engine, 4);
    advance(engine, 6);
    engine.queueEncounterCommand(jump);
    advance(engine, 7);
    expect(engine['worldState'].getNpc(BOSS)).toMatchObject({ spawnTick: 7, vitals: { hp: 2625 } });
    expect(firstBossClip(engine, 8).tick).toBe(13);
  });

  it('replaces a pending natural morph with an active P3 on a P3 jump', () => {
    const engine = setup({ start: 'phase-two-combat', tile: [35, 26], mechanics: { infiniteHealth: true } });
    advance(engine, 2);
    engine.setBossHp(0);
    advance(engine, 4);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8373, untargetable: true })]);
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' });
    advance(engine, 5);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625, spawnTick: 5 })]);
    const said: string[] = [];
    for (let tick = 6; tick <= 10; tick++) {
      advance(engine, tick);
      for (const event of engine.getLastTickEvents()) {
        if (event.type === 'overhead_text' && event.overheadText) said.push(String(event.overheadText));
      }
      expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, spawnTick: 5 })]);
    }
    expect(said).toEqual([]);
    expect(firstBossClip(engine, 11).tick).toBe(11);
  });

  it('clears the Enrage tornado on a P3 jump, then starts a fresh P2', () => {
    const engine = setup({ start: 'phase-two-combat', tile: [35, 26] });
    advance(engine, 6);
    expect(engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' })).toBe(true);
    advance(engine, 7);
    expect(engine.getState().npcs).toEqual([
      expect.objectContaining({ npcTypeId: 8374, hp: 525, maxHp: 2625 }),
      expect.objectContaining({ npcTypeId: 8386 }),
    ]);
    expect(engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' })).toBe(
      true,
    );
    advance(engine, 8);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625 })]);
    advance(engine, 14);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625 })]);
    expect(
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-two-combat' }),
    ).toBe(true);
    advance(engine, 15);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, hp: 2625 })]);
  });

  it('shows the Phase 2 attack timer from the first windup through repeat Reds', () => {
    const engine = setup({ start: 'phase-two-entry', tile: [35, 26], mechanics: { infiniteHealth: true } });
    const timers = () => engine.getState().npcs.flatMap(({ attackTimer }) => (attackTimer ? [attackTimer] : []));

    advance(engine, 12);
    expect(timers()).toEqual([]);
    advance(engine, 13);
    expect(timers()).toEqual([{ nextAttackTick: 16, attackSpeed: 4 }]);
    advance(engine, 16);
    expect(timers()).toEqual([{ nextAttackTick: 20, attackSpeed: 4 }]);

    engine.setBossHp(918);
    advance(engine, 20);
    expect(timers()).toEqual([{ nextAttackTick: 32, attackSpeed: 4 }]);
    advance(engine, 56);
    expect(timers()).toEqual([{ nextAttackTick: 64, attackSpeed: 4 }]);
    advance(engine, 64);
    expect(timers()).toEqual([{ nextAttackTick: 76, attackSpeed: 4 }]);
  });

  it.each([
    [0.3, 1586],
    [0.34, 1583],
  ])('summons on the first attack with the ordinary one-in-three chance (draw %s)', (roll, spotAnimId) => {
    const engine = setup({ start: 'phase-two-entry', tile: [35, 26], roll: () => roll });
    advance(engine, 16);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(spotAnimId);
  });

  describe('the Webs practice start', () => {
    const webShotTicks = (engine: SimulationEngine, from: number, to: number) => {
      const ticks: number[] = [];
      for (let tick = from; tick <= to; tick++) {
        advance(engine, tick);
        const shots = cue(engine)
          .flatMap(({ projectiles }) => projectiles)
          .filter(({ spotAnimId }) => spotAnimId === 1601);
        if (shots.length > 0) ticks.push(tick);
      }
      return ticks;
    };
    const expectWebOpening = (engine: SimulationEngine, spawn: number, hp = 709) => {
      const boss = engine['worldState'].getNpc(BOSS)!;
      // Practice policy: she opens five tiles north of the anchor, facing south with no target, and
      // walks in from +1. She arrives at +5 and spins on her next turn, with no basic attack before it.
      expect(boss).toMatchObject({ npcTypeId: 8374, position: [29, 26], facing: 0, vitals: { hp, maxHp: 2625 } });
      expect(boss.combat.targetId).toBeNull();
      expect(boss.combat.attackSpeed).not.toBe(5);
      for (let step = 1; step <= 5; step++) {
        advance(engine, spawn + step);
        expect(boss.position).toEqual([29, 26 - step]);
      }
      const spin = firstBossClip(engine, spawn + 6);
      expect(spin).toEqual({ tick: spawn + 6, clipId: 'web' });
      expect(boss.position).toEqual([29, 21]);
      // A first spin facing south: no far-side opener, near-player volleys from +4.
      expect(boss.facing).toBe(0);
      expect(webShotTicks(engine, spin.tick + 1, spin.tick + 6)).toEqual([spin.tick + 4, spin.tick + 5, spin.tick + 6]);
    };

    it('opens Phase 3 at 27% health and walks to the anchor and spins the webs on arrival', () => {
      const engine = setup({ start: 'webs', tile: [32, 20], mechanics: { infiniteHealth: true } });
      expect(engine.playerPosition).toEqual([32, 20]);
      expect(engine.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toEqual([8374]);
      expectWebOpening(engine, 0);
    });

    it('starts the same opening from a practice jump', () => {
      const engine = setup({ start: 'phase-three', tile: [32, 20], mechanics: { infiniteHealth: true } });
      advance(engine, 10);
      expect(engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'webs' })).toBe(true);
      advance(engine, 11);
      expect(engine.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toEqual([8374]);
      expectWebOpening(engine, 11);
    });

    it('opens at the chosen health from the start, a tick-zero edit and a practice jump', () => {
      const mechanics = { infiniteHealth: true, [VERZIK_START_KEY]: 'webs', [VERZIK_WEBS_HP_KEY]: '40' };
      expectWebOpening(setup({ start: 'webs', tile: [32, 20], mechanics }), 0, 1050);

      const edited = setup({ start: 'webs', tile: [32, 20], mechanics: { infiniteHealth: true } });
      edited.setMechanicsConfig(mechanics);
      expect(edited.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 1050 })]);

      const jumped = setup({ start: 'phase-three', tile: [32, 20], mechanics: { infiniteHealth: true } });
      advance(jumped, 10);
      jumped.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'webs', hpPercent: 22 });
      advance(jumped, 11);
      expectWebOpening(jumped, 11, 578);
    });

    it('falls back to 27% for a health it cannot read', () => {
      for (const value of ['0', '101', '26.5', 'low', '', true]) {
        const engine = setup({ start: 'webs', tile: [32, 20], mechanics: { [VERZIK_WEBS_HP_KEY]: value } });
        expect(engine.getState().npcs[0].hp, String(value)).toBe(709);
      }
    });

    it('enrages on the first tick at 20% or less and keeps the walk and spin on time', () => {
      const engine = setup({
        start: 'webs',
        tile: [32, 20],
        mechanics: { infiniteHealth: true, [VERZIK_WEBS_HP_KEY]: '20' },
      });
      const boss = engine['worldState'].getNpc(BOSS)!;
      expect(engine.getState().npcs.map(({ npcTypeId, hp }) => [npcTypeId, hp])).toEqual([[8374, 525]]);
      advance(engine, 1);
      expect(boss.combat.attackSpeed).toBe(5);
      expect(engine.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toEqual([8374, 8386]);
      expect(firstBossClip(engine, 6)).toEqual({ tick: 6, clipId: 'web' });
      expect(boss.position).toEqual([29, 21]);
    });

    it('drops attacks during the walk in and takes one clicked on arrival at spin start', () => {
      const engine = setup({ start: 'webs', tile: [32, 20], mechanics: { infiniteHealth: true } });
      engine.setEquipment({ weapon: 4151 }); // Abyssal whip.
      const playerAttacked = () =>
        engine.getLastTickEvents().some((event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'player');
      engine.applyAction({ type: 'attackTarget', targetId: BOSS });
      for (let tick = 1; tick <= 5; tick++) {
        advance(engine, tick);
        expect(playerAttacked()).toBe(false);
      }
      engine.applyAction({ type: 'attackTarget', targetId: BOSS });
      advance(engine, 6);
      expect(cue(engine)[0]?.animations[0].clipId).toBe('web');
      expect(playerAttacked()).toBe(true);
    });

    it('pushes a player out of the spin footprint after a jump, then takes a fresh attack', () => {
      // The anchor footprint's centre tile: she walks over the player and the spin pushes them out of
      // the south edge.
      const inside: Coordinate = [32, 24];
      const engine = setup({ start: 'phase-three', tile: inside, mechanics: { infiniteHealth: true } });
      engine.setEquipment({ weapon: 4151 }); // Abyssal whip.
      const playerAttacked = () =>
        engine.getLastTickEvents().some((event) => isCoreEvent(event, 'attack_started') && event.sourceId === 'player');
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'webs' });
      advance(engine, 1, inside);
      const boss = engine['worldState'].getNpc(BOSS)!;
      expect(boss.spawnTick).toBe(1);
      expect(boss.position).toEqual([29, 26]);
      advance(engine, 6, inside);
      expect(boss.position).toEqual([29, 21]);
      advance(engine, 7, inside);
      expect(cue(engine)[0]?.animations[0].clipId).toBe('web');
      expect(engine.getLastTickEvents().find((event) => isCoreEvent(event, 'player_forced_move'))).toMatchObject({
        from: inside,
        to: [32, 20],
      });
      // Out of the footprint and the spin started, a fresh click attacks.
      engine.applyAction({ type: 'attackTarget', targetId: BOSS });
      advance(engine, 8);
      expect(playerAttacked()).toBe(true);
    });
  });

  it('offers playable starts and opens the plain route on P2 with the throne departure', () => {
    expect(VERZIK_CONTROLS.mechanicsToggles).toEqual([
      expect.objectContaining({
        label: 'Start at',
        choices: [
          { value: 'phase-two-entry', label: 'P2' },
          { value: 'phase-three', label: 'P3' },
          { value: 'webs', label: 'Webs' },
          { value: 'enrage', label: 'Enrage' },
        ],
      }),
      expect.objectContaining({ key: VERZIK_PURPLE_NYLOCAS_KEY, label: 'Purple Nylocas' }),
      expect.objectContaining({ key: VERZIK_P3_SPECIALS_KEY, label: 'P3 Specials' }),
      expect.objectContaining({ key: VERZIK_TARGETS_USER_KEY, label: 'Verzik always targets you' }),
    ]);
    expect(VERZIK_CONTROLS.defaultMechanicsConfig).toEqual({
      [VERZIK_START_KEY]: 'phase-two-entry',
      [VERZIK_WEBS_HP_KEY]: '27',
      [VERZIK_PURPLE_NYLOCAS_KEY]: true,
      [VERZIK_P3_SPECIALS_KEY]: true,
      [VERZIK_TARGETS_USER_KEY]: true,
    });
    const query = VERZIK_CONTROLS.routeQuery;
    const mechanics = query?.read(new URLSearchParams(''));
    expect(mechanics).toEqual({ [VERZIK_START_KEY]: 'phase-two-entry' });
    expect(query?.read(new URLSearchParams('phase=phase-two-entry'))).toEqual(mechanics);
    expect(query?.write(mechanics!)).toBe('');

    const engine = new SimulationEngine({
      encounter: new VerzikEncounter(),
      mechanics: mechanics!,
      enableIntro: false,
    });
    expect(engine.playerPosition).toEqual([35, 26]);
    advance(engine, 1);
    const departure = expect.objectContaining({
      type: 'overhead_text',
      anchor: { kind: 'actor', actorId: 'verzik-throne-departure' },
      overheadText: 'You think you can defeat me?',
    });
    expect(engine.getLastTickEvents()).toContainEqual(departure);
    advance(engine, 2);
    expect(engine.getLastTickEvents()).not.toContainEqual(departure);
    advance(engine, 13);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, hp: 2625 })]);
  });

  it('flies the throne departure south with a double step at +3, holding Y24 from +10', () => {
    // tob-normal-mage-packet-data-1.txt t2282–2295 and 248/248 Normal Mode transitions on Blert.io:
    // the southwest Y by tick from +0, the active form at +13.
    const engine = setup({ start: 'phase-two-entry' });
    const ys: number[] = [];
    for (let tick = 0; tick <= 12; tick++) {
      advance(engine, tick);
      const departure = engine.getState().npcs.find(({ id }) => id === 'verzik-throne-departure');
      expect(departure?.position[0], `tick ${tick}`).toBe(30);
      ys.push(departure!.position[1]);
    }
    expect(ys).toEqual([35, 34, 33, 31, 30, 29, 28, 27, 26, 25, 24, 24, 24]);
    advance(engine, 13);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8372, position: [31, 25] })]);
  });

  it('uses the throne departure in place of the countdown on a Phase 2 restart', () => {
    const countsDown = (start: string, origin: 'entry' | 'restart') =>
      encounterCountsDownFightStart('verzik', { [VERZIK_START_KEY]: start }, origin);
    expect(countsDown('phase-two-entry', 'entry')).toBe(true);
    expect(countsDown('phase-two-entry', 'restart')).toBe(false);
    // The default start is the Phase 2 entry.
    expect(encounterCountsDownFightStart('verzik', {}, 'entry')).toBe(true);
    expect(encounterCountsDownFightStart('verzik', {}, 'restart')).toBe(false);
    expect(countsDown('phase-three', 'restart')).toBe(true);
    expect(countsDown('webs', 'restart')).toBe(true);
    expect(countsDown('enrage', 'restart')).toBe(true);
  });

  it('names the opening each Start choice and each practice jump leads into', () => {
    const start = (value?: string) =>
      encounterOpeningLabel('verzik', { mechanics: value === undefined ? {} : { [VERZIK_START_KEY]: value } });
    const choices = VERZIK_CONTROLS.mechanicsToggles.find(({ key }) => key === VERZIK_START_KEY)?.choices ?? [];
    expect(choices.map(({ value }) => [value, start(value)])).toEqual([
      ['phase-two-entry', 'Phase 2'],
      ['phase-three', 'Phase 3'],
      ['webs', 'Phase 3 · Webs'],
      ['enrage', 'Phase 3 · Enrage'],
    ]);
    // The default start, and an unknown saved one, run as the Phase 2 entry.
    expect(start()).toBe('Phase 2');
    expect(start('phase-four')).toBe('Phase 2');
    const jump = (phase: VerzikPracticePhase) =>
      encounterOpeningLabel('verzik', { command: { encounter: 'verzik', type: 'jump-to-phase', phase } });
    expect(Object.keys(VERZIK_PHASE_JUMPS).map((phase) => [phase, jump(phase as VerzikPracticePhase)])).toEqual([
      ['phase-two-combat', 'Phase 2'],
      ['reds', 'Phase 2 · Reds'],
      ['phase-three', 'Phase 3'],
      ['webs', 'Phase 3 · Webs'],
      ['enrage', 'Phase 3 · Enrage'],
    ]);
    // Another encounter names none.
    expect(encounterOpeningLabel('yama_p3', { mechanics: {} })).toBeNull();
    expect(encounterOpeningLabel('yama_p3', { command: { encounter: 'yama_p3', type: 'spawn-fireball' } })).toBeNull();
  });

  it('sets the east-side start on a fresh entry or a tick-zero setup edit', () => {
    const mechanics = { [VERZIK_START_KEY]: 'phase-two-entry' };
    const fresh = new SimulationEngine({ encounter: new VerzikEncounter(), mechanics, enableIntro: false });
    expect(fresh.getState()).toMatchObject({ playerPosition: [35, 26], playerFacingAngle: 512 });
    // A run without a saved start opens the same entry.
    const unset = new SimulationEngine({ encounter: new VerzikEncounter(), enableIntro: false });
    expect(unset.getState()).toMatchObject({ playerPosition: [35, 26], playerFacingAngle: 512 });
    expect(unset.getState().npcs).toEqual(fresh.getState().npcs);

    const edited = setup();
    edited.setMechanicsConfig(mechanics);
    expect(edited.getState()).toMatchObject({ playerPosition: [35, 26], playerFacingAngle: 512 });
    expect(edited.getState().npcs).toHaveLength(8);

    edited.setMechanicsConfig({ [VERZIK_START_KEY]: 'phase-three' });
    expect(edited.playerPosition).toEqual([32, 20]);
    expect(edited.getState().npcs.map(({ npcTypeId }) => npcTypeId)).toEqual([8374]);
  });

  it.each([
    { weapon: 22325, speed: 5, swings: PHASE_TWO_SCYTHE_WALK.swings },
    { weapon: 12006, speed: 4, swings: [14, 18, 22, 26, 30] },
  ])('runs the Phase 2 step-back inputs with weapon $weapon without a bounce or urn hit', ({
    weapon,
    speed,
    swings,
  }) => {
    const trace = PHASE_TWO_SCYTHE_WALK;
    const engine = setup({ start: 'phase-two-entry', tile: [...trace.back], roll: () => 0.9 });
    engine.setEquipment({ weapon });
    // Pinned cache weapon speed. This test runs without an item definition loader.
    engine['worldState'].getPlayer()!.equipmentStats.attackSpeed = speed;
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
    advance(engine, 13);
    const stepOut = new Set<number>(trace.stepOut);
    const stepIn = new Set<number>(trace.stepIn);
    const urns = new Set<number>(trace.urns);
    const expectedSwings = new Set<number>(swings);
    for (let tick = 14; tick <= 30; tick++) {
      if (stepOut.has(tick)) engine.applyAction({ type: 'attackTarget', targetId: null });
      if (stepIn.has(tick)) engine.applyAction({ type: 'attackTarget', targetId: VERZIK_ACTOR_ID });
      advance(engine, tick, stepOut.has(tick) ? [...trace.back] : undefined);
      if (stepOut.has(tick)) expect(engine.playerPosition).toEqual(trace.back);
      if (stepIn.has(tick)) expect(engine.playerPosition).toEqual(trace.melee);
      const urn = cue(engine)
        .flatMap(({ projectiles }) => projectiles)
        .find(({ spotAnimId }) => spotAnimId === 1583);
      expect(urn?.target).toEqual(urns.has(tick) ? { kind: 'tile', position: trace.back } : undefined);
      expect(
        engine
          .getLastTickEvents()
          .some(
            (event) =>
              event.type === 'attack_started' && event.sourceId === 'player' && event.targetId === VERZIK_ACTOR_ID,
          ),
      ).toBe(expectedSwings.has(tick));
    }
    expect(engine.getDamageHistory().filter(({ targetId }) => targetId === 'player')).toEqual([]);
  });

  it.each([
    { tile: [29, 25], delayCycles: 60 }, // A:t44–46, center distance 3
    { tile: [28, 29], delayCycles: 60 }, // A:t16–18, distance 4
    { tile: [37, 22], delayCycles: 90 }, // A:t24–27, distance 5
    { tile: [38, 21], delayCycles: 120 }, // B:t44–48, distance 6
    { tile: [25, 30], delayCycles: 120 }, // E:t32–36, distance 7
    { tile: [24, 24], delayCycles: 150 }, // C:t72–77, distance 8
  ] satisfies { tile: Coordinate; delayCycles: number }[])('lands the urn after $delayCycles cycles from $tile', ({
    tile,
    delayCycles,
  }) => {
    const engine = setup({ start: 'phase-two-combat', tile, roll: () => 0.9 });
    advance(engine, 3);
    expect(cue(engine)[0]?.projectiles).toEqual([
      expect.objectContaining({
        spotAnimId: 1583,
        sourcePosition: [32.5, 26.5],
        target: { kind: 'tile', position: tile },
        startDelayCycles: 21,
        endDelayCycles: delayCycles,
      }),
    ]);
    expect(cue(engine)[0]?.graphics).toEqual([
      { spotAnimId: 1584, target: { kind: 'tile', position: tile }, delayCycles, height: 0 },
    ]);
  });

  it('faces the marked tile when the player moves during the urn windup', () => {
    // A:t15–16 turns toward (28,29) as the player moves.
    const engine = setup({ start: 'phase-two-combat', tile: [28, 29], roll: () => 0.9 });
    advance(engine, 2);
    advance(engine, 3, [30, 27]);
    expect(engine.playerPosition).toEqual([30, 27]);
    expect(engine.getState().npcs[0].facingAngle).toBe(721);
    expect(cue(engine)[0]?.projectiles[0].target).toEqual({ kind: 'tile', position: [28, 29] });
  });

  it('gives the distant solo player time to leave the cabbage mark after five ticks', () => {
    const trace = SOLO_LONG_URN_DODGE;
    const windup = 3;
    const move = windup + trace.movesAway - trace.windup;
    const arrival = windup + 7;
    const engine = setup({ start: 'phase-two-combat', tile: [...trace.mark], roll: () => 0.9 });
    advance(engine, windup);
    expect(cue(engine)[0]?.projectiles[0]).toMatchObject({ spotAnimId: 1583, endDelayCycles: 210 });
    advance(engine, move - 1);
    advance(engine, move, [...trace.destination]);
    advance(engine, arrival);
    expect(engine.getDamageHistory()).toEqual([]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: VERZIK_IMPACT_AUDIO_EVENT, impact: 'urnbomb', position: trace.mark }),
    );
  });

  it('lands party cabbages together using the selected teammate while the recorder stays on a separate mark', () => {
    const trace = PHASE_TWO_PARTY_URN;
    const frames = [trace.windup, trace.windup + 1, trace.damage, trace.damage + 1].map((tick) => ({
      tick,
      player: [...trace.recorder] satisfies Coordinate,
      after: [...trace.recorder] satisfies Coordinate,
      overhead: 'RANGED' as const,
      teammates: (tick === trace.windup ? trace.teammates : trace.teammatesAfterWindup).map(({ id, tile }) => ({
        id,
        tile: [...tile] satisfies Coordinate,
      })),
      cast:
        tick === trace.windup
          ? {
              primary: trace.primary,
              actualMarks: trace.marks.map((tile) => [...tile] satisfies Coordinate),
              actualDelay: trace.damage - trace.windup,
            }
          : undefined,
    }));
    expect(replayPartyUrnbombs(trace.windup - 1, frames, 'party')).toMatchObject({
      urnTimingsMatched: 1,
      marksMatched: 4,
      extraMarks: 0,
      matchedUrnDamage: [trace.damage],
      extraUrnDamage: [],
    });
    expect(replayPartyUrnbombs(trace.windup - 1, frames, 'recorder')).toMatchObject({
      urnTimingsMatched: 0,
      marksMatched: 1,
      matchedUrnDamage: [],
      extraUrnDamage: [trace.damage + 1],
    });
  });

  it('plays the urn impact at the marked tile after a dodge', () => {
    const { urn } = VERZIK_AUDIO_CAPTURE;
    const engine = setup({ start: 'phase-two-combat', tile: [...urn.mark], roll: () => 0.9 });
    const windup = 3;
    const landing = windup + urn.arrival - urn.windup;
    const sounds = () => engine.getLastTickEvents().filter(({ type }) => type === VERZIK_IMPACT_AUDIO_EVENT);
    advance(engine, windup);
    expect(sounds()).toEqual([]);
    advance(engine, landing - 1, [37, 25]);
    expect(engine.playerPosition).not.toEqual(urn.mark);
    expect(sounds()).toEqual([]);
    advance(engine, landing);
    expect(sounds()).toEqual([expect.objectContaining({ impact: 'urnbomb', position: urn.mark })]);
    expect(engine.getDamageHistory()).toEqual([]);
    expect(engine.getLastTickEvents().filter(({ type }) => type === 'overhead_text')).toEqual([]);
    advance(engine, landing + 1);
    expect(sounds()).toEqual([]);
  });

  it.each(NYLO_NORTH_SPAWN.npcTypeIds)('holds Nylocas %s at its spawn tile before pursuit', (npcTypeId) => {
    const rolls = [0, (npcTypeId - 8381 + 0.5) / 3];
    const engine = setup({ start: 'phase-two-combat', roll: () => rolls.shift() ?? 0.9 });
    const spawn = 3;
    const nylo = () => engine.getState().npcs.find((npc) => npc.npcTypeId === npcTypeId);
    for (let t = spawn; t < spawn + NYLO_NORTH_SPAWN.approachDelay; t++) {
      advance(engine, t);
      expect(nylo()?.position).toEqual(NYLO_NORTH_SPAWN.position);
    }
    advance(engine, spawn + NYLO_NORTH_SPAWN.approachDelay);
    expect(nylo()?.position).not.toEqual(NYLO_NORTH_SPAWN.position);
  });

  it('lets a young Nylocas resume pursuit after the player runs away from early contact', () => {
    const { beforeByTick, explosionOffset, explosionTile } = SOLO_NYLO_EARLY_CONTACT;
    const engine = setup({ start: 'phase-two-combat', tile: [...beforeByTick[0]], roll: () => 0.1 });
    const player = engine['worldState'].getPlayer()!;
    const spawn = 3;
    advance(engine, spawn - 1);
    for (const [offset, tile] of beforeByTick.entries()) {
      player.position = [...tile];
      advance(engine, spawn + offset);
      const clips = cue(engine).flatMap(({ animations }) => animations.map(({ clipId }) => clipId));
      expect(clips.includes('explode')).toBe(offset === explosionOffset);
    }
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ id: 'verzik-nylo-3', position: explosionTile, untargetable: true }),
    );
    expect(engine.getDamageHistory().some(({ source }) => source === 'Verzik Nylocas')).toBe(false);
  });

  it('keeps pursuing when a Nylocas reaches diagonal contact', () => {
    const { from, beforeByTick, explosionTile } = SOLO_NYLO_DIAGONAL_CONTACT;
    const engine = setup({ start: 'phase-two-combat', tile: [...beforeByTick[0]], roll: () => 0.9 });
    const world = engine['worldState'];
    const player = world.getPlayer()!;
    const id = 'verzik-nylo-diagonal';
    world.registerNpc(nylocas(id, 8383, [...from], -7));
    for (const [offset, tile] of beforeByTick.entries()) {
      player.position = [...tile];
      advance(engine, offset + 1);
      const clips = cue(engine).flatMap(({ animations }) => animations.filter(({ actorId }) => actorId === id));
      expect(clips.some(({ clipId }) => clipId === 'explode')).toBe(offset === beforeByTick.length - 1);
    }
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ id, position: explosionTile, untargetable: true }),
    );
    expect(engine.getDamageHistory().some(({ source }) => source === 'Verzik Nylocas')).toBe(false);
  });

  it.each([
    { edge: 'east', from: [40, 26] as Coordinate, player: [46, 26] as Coordinate },
    { edge: 'north', from: [38, 28] as Coordinate, player: [38, 34] as Coordinate },
  ])('reaches a player on the $edge edge, where its footprint cannot stand on their tile', ({ from, player }) => {
    const engine = setup({ tile: player, mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const world = engine['worldState'];
    const id = 'verzik-nylo-edge';
    world.registerNpc(nylocas(id, 8381, [...from], -7));
    advance(engine, 1, player);
    expect(world.getNpc(id)?.position).not.toEqual(from);
    let fuse: number | undefined;
    // Spawned at -7, a stalled Nylocas only explodes at its age-26 timeout on tick 19.
    for (let tick = 2; tick <= 12 && fuse === undefined; tick++) {
      advance(engine, tick, player);
      const clips = cue(engine).flatMap(({ animations }) => animations.filter(({ actorId }) => actorId === id));
      if (clips.some(({ clipId }) => clipId === 'explode')) fuse = tick;
    }
    expect(fuse).toBeDefined();
  });

  it.each([
    VERZIK_BOUNCE_CAPTURE,
    VERZIK_WEST_BOUNCE_CAPTURE,
    VERZIK_UNDERNEATH_STOMP_CAPTURE,
  ])('cues the player knockback animation and slide from $from one tick after windup', ({
    windupTick,
    impactTick,
    from,
    walk,
    to,
    facing,
    sequenceId,
    windupSequenceId,
  }) => {
    const engine = setup({ start: 'phase-two-combat', tile: [...from], roll: () => 0.4 });
    advance(engine, 2);
    advance(engine, 3, [...walk]);
    expect(cue(engine)[0]?.animations).toEqual([
      expect.objectContaining({ actorId: 'verzik-phase-two', clipId: 'bounce', delayCycles: 10 }),
    ]);
    expect(VERZIK_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === 8372)?.attackClips?.bounce).toBe(
      windupSequenceId,
    );
    expect(engine.getLastTickEvents().some((event) => isCoreEvent(event, 'player_forced_move'))).toBe(false);
    expect(engine.playerPosition).toEqual(from);
    expect(engine.getDamageHistory()).toEqual([]);

    const landing = 3 + impactTick - windupTick;
    advance(engine, landing);
    expect(engine.getLastTickEvents().find((event) => isCoreEvent(event, 'player_forced_move'))).toMatchObject({
      tick: landing,
      from,
      to,
      sequenceId,
    });
    expect(engine.getState()).toMatchObject({ playerPosition: to, playerFacingAngle: facing, playerMovementPath: [] });
    expect(engine.getDamageHistory()).toEqual([expect.objectContaining({ source: 'Verzik bounce', tick: landing })]);
  });

  it.each([
    { tile: [31, 26] as Coordinate, damage: 82, underneath: true },
    { tile: [30, 26] as Coordinate, damage: 0, underneath: false },
  ])('announces the underneath stomp and guarantees its accuracy at $tile', ({ tile, damage, underneath }) => {
    const engine = setup({ start: 'phase-two-combat', tile, roll: () => 0.999 });
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectMelee });
    advance(engine, 3);
    const stomp = expect.objectContaining({
      type: 'overhead_text',
      anchor: { kind: 'actor', actorId: VERZIK_ACTOR_ID },
      overheadText: "There's nothing for you there!",
    });
    expect(engine.getLastTickEvents().filter((event) => isCoreEvent(event, 'overhead_text'))).toEqual(
      underneath ? [stomp] : [],
    );
    advance(engine, 4);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({ tick: 4, source: 'Verzik bounce', effectiveDamage: damage }),
    ]);
  });

  it('stomps a player on the center tile south, whichever way they came in, and releases movement', () => {
    // Blert.io: all five Normal Mode center stomps land on (32,21), including duo
    // 8e07d4af-3aae-40d4-83d3-c11b06fbcaa2 t457 and t477. This player comes in from the east.
    const center: Coordinate = [32, 26];
    const landing: Coordinate = [32, 21];
    const escapeTile: Coordinate = [33, 21];
    const engine = setup({
      start: 'phase-two-combat',
      tile: [36, 26],
      mechanics: { infiniteHealth: true },
      roll: () => 0.9,
    });

    advance(engine, 3); // The first cabbage turns Verzik east.
    advance(engine, 6, center);
    expect(engine.playerPosition).toEqual(center);
    advance(engine, 7);
    expect(cue(engine)[0]?.animations[0]?.clipId).toBe('bounce');
    expect(engine.playerPosition).toEqual(center);

    advance(engine, 8);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'player_forced_move', from: center, to: landing, sequenceId: 1157 }),
    );
    expect(engine.getState()).toMatchObject({ playerPosition: landing, playerFacingAngle: 0 });

    advance(engine, 13, escapeTile);
    expect(engine.playerPosition).toEqual(landing);
    advance(engine, 14, escapeTile);
    expect(engine.playerPosition).toEqual(escapeTile);
  });

  // /w/Justiciar_armour: a +450 crush bonus takes 450/3,000 off a crush hit.
  it('reduces the stomp, a crush attack, by the full Justiciar set', () => {
    const engine = setup({ start: 'phase-two-combat', tile: [31, 26], roll: () => 0.999 });
    engine.setEquipment(JUSTICIAR_SET);
    const player = engine['worldState'].getPlayer()!;
    player.equipmentStats = { ...player.equipmentStats, defenceCrush: 450 };
    advance(engine, 4);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({ source: 'Verzik bounce', baseDamage: 82, effectiveDamage: Math.floor(82 * 0.85) }),
    ]);
  });

  it('keeps the player on the cabbage mark through five ticks of bounce recovery', () => {
    // A:t21–27 misses the bounce, then takes cabbage damage despite clicking away at +5.
    // E:t165/167 accepts a prayer switch during recovery.
    const engine = setup({ start: 'phase-two-combat', tile: [30, 25], roll: () => 0.99 });
    advance(engine, 4);
    expect(engine.getDamageHistory()).toEqual([
      expect.objectContaining({ tick: 4, source: 'Verzik bounce', effectiveDamage: 0 }),
    ]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'overhead_text',
        anchor: { kind: 'actor', actorId: 'player' },
        overheadText: 'Bye!',
        overheadTextPlugin: 'tobMistakes',
      }),
    );
    advance(engine, 5);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
    advance(engine, 6, [27, 24]);
    expect(engine.getState().activePrayer).toBe(PrayerType.ProtectRange);
    expect(engine.playerPosition).toEqual([27, 25]);
    advance(engine, 9, [27, 24]);
    expect(engine.playerPosition).toEqual([27, 25]);
    expect(engine.getLastTickEvents().filter(({ type }) => type === 'overhead_text')).toEqual([]);
    advance(engine, 10, [27, 24]);
    expect(engine.playerPosition).toEqual([27, 24]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'overhead_text',
        anchor: { kind: 'actor', actorId: 'player' },
        overheadText: "I'm eating cabbages!",
        overheadTextPlugin: 'tobMistakes',
      }),
    );
    expect(engine.getDamageHistory().at(-1)).toMatchObject({
      tick: 10,
      source: 'Verzik urnbomb',
      prayedCorrectly: true,
    });
  });

  it('allows a step before a follow-up cabbage with a longer flight', () => {
    const engine = setup({ start: 'phase-two-combat', tile: [33, 26], roll: () => 0.99 });
    advance(engine, 4);
    expect(engine.playerPosition).toEqual([38, 26]);
    advance(engine, 7);
    expect(cue(engine)[0]?.projectiles[0]).toMatchObject({
      endDelayCycles: 120,
      target: { kind: 'tile', position: [38, 26] },
    });
    advance(engine, 10, [38, 27]);
    expect(engine.playerPosition).toEqual([38, 27]);
    advance(engine, 11);
    expect(engine.getDamageHistory().some(({ source }) => source === 'Verzik urnbomb')).toBe(false);
  });

  it.each([
    { tick: 19, attacks: false },
    { tick: 20, attacks: true },
  ])('lets a knocked-back player attack from reaction +4, not before (tick $tick)', ({ tick, attacks }) => {
    // Blert.io: 17 victims across scales attack at windup +5 and none earlier, e.g. solo
    // ff196fc1-fefe-4c13-8656-67d28890e2e2 (windup t470, reaction t471, attack t475). Here the reds
    // summon at t3, the bounce winds up at t15 and lands at t16, beside the Matomenos at (27,26).
    const engine = setup({
      start: 'phase-two-combat',
      tile: [30, 25],
      mechanics: { infiniteHealth: true },
      roll: () => 0.99,
    });
    engine.setBossHp(900);
    advance(engine, 16);
    expect(engine.playerPosition).toEqual([27, 25]);
    advance(engine, tick - 1);
    engine.applyAction({ type: 'attackTarget', targetId: 'verzik-matomenos-3' });
    advance(engine, tick);
    expect(engine.playerPosition).toEqual([27, 25]);
    const started = engine
      .getLastTickEvents()
      .some((event) => event.type === 'attack_started' && event.sourceId === 'player');
    expect(started).toBe(attacks);
  });

  it.each([5698, 12006, 26484, 29796])('transfers weapon %d poison on the next boss attack', (weapon) => {
    const poison = ATHANATOS_POISON_CAPTURE;
    const markTick = 15;
    const offset = markTick - poison.mark;
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      tile: [...PURPLE_IMPACT.tile],
      roll: () => 0,
    });
    engine.setEquipment({ weapon });
    advance(engine, 3);
    const delayCycles = 30 * (PURPLE_IMPACT.landed - PURPLE_IMPACT.cast);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1586, endDelayCycles: delayCycles }),
    );
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toContainEqual(
      expect.objectContaining({
        spotAnimId: PURPLE_IMPACT.spotAnimId,
        target: { kind: 'tile', position: PURPLE_IMPACT.tile },
        delayCycles,
        height: 0,
      }),
    );
    advance(engine, 11, [37, 24]);
    expect(engine.getState().npcs.some(({ npcTypeId }) => npcTypeId === 8384)).toBe(false);
    advance(engine, 12);
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ npcTypeId: 8384, position: [36, 21], facingAngle: PURPLE_IMPACT.spawnFacing }),
    );
    advance(engine, 13);
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({ npcTypeId: 8384, facingAngle: PURPLE_IMPACT.facingBoss }),
    );
    advance(engine, markTick - 1);
    engine.applyAction({ type: 'attackTarget', targetId: 'verzik-athanatos' });
    advance(engine, markTick);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'attack_started', sourceId: 'player', targetId: 'verzik-athanatos' }),
    );
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toContainEqual({
      ...poison.aura,
      target: { kind: 'attached', actorId: 'verzik-athanatos' },
      delayCycles: 0,
    });
    advance(engine, poison.transfer + offset - 1);
    expect(engine.getState().npcs.find(({ id }) => id === VERZIK_ACTOR_ID)?.hp).toBe(2625);
    advance(engine, poison.transfer + offset);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1588, target: expect.objectContaining({ actorId: 'verzik-phase-two' }) }),
    );
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'hitsplat_spawned', targetId: 'verzik-phase-two', hitsplatType: 'poison' }),
    );
    // The lowest roll of the 65–75 transfer (Blert.io: 37 of 110 solo transfers fall below 68).
    expect(engine.getState().npcs.find(({ id }) => id === 'verzik-phase-two')?.hp).toBe(2625 - 65);
    advance(engine, poison.exitAnimation + offset);
    expect(cue(engine).flatMap(({ animations }) => animations)).toContainEqual(
      expect.objectContaining({ actorId: 'verzik-athanatos', clipId: 'poison' }),
    );
    advance(engine, poison.removal + offset);
    expect(engine.getState().npcs.some(({ npcTypeId }) => npcTypeId === 8384)).toBe(false);
  });

  it.each([12926, 28688])('marks Athanatos before a blowpipe projectile from %d arrives', (weapon) => {
    const trace = ATHANATOS_BLOWPIPE_CAPTURE;
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      tile: [37, 22],
      roll: () => 0,
    });
    engine.setEquipment({ weapon });
    engine['lookupItemStats'] = (itemId) => (itemId === 11230 ? createEmptyStats() : null);
    advance(engine, 3);
    advance(engine, 12, [39, 22]);
    const launch = 13;
    const offset = launch - trace.launched;
    advance(engine, launch - 1);
    engine.applyAction({ type: 'attackTarget', targetId: 'verzik-athanatos' });
    advance(engine, launch);
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toContainEqual({
      ...ATHANATOS_POISON_CAPTURE.aura,
      target: { kind: 'attached', actorId: 'verzik-athanatos' },
      delayCycles: 0,
    });
    expect(engine.getLastTickEvents()).not.toContainEqual(
      expect.objectContaining({ type: 'hitsplat_spawned', targetId: 'verzik-athanatos' }),
    );
    engine.setEquipment({ weapon: 4151 });
    advance(engine, trace.transfer + offset);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({ type: 'hitsplat_spawned', targetId: VERZIK_ACTOR_ID, hitsplatType: 'poison' }),
    );
  });

  it('walks inside the active purple Athanatos footprint', () => {
    const trace = ATHANATOS_WALK_UNDER_CAPTURE;
    const engine = setup({ start: 'phase-two-combat', tile: [...trace.mark], roll: () => 0 });
    advance(engine, 3);
    advance(engine, 9, [...trace.from]);
    expect(engine.getState().npcs).toContainEqual(
      expect.objectContaining({
        npcTypeId: 8384,
        position: trace.position,
      }),
    );
    advance(engine, 10, [...trace.to]);
    expect(engine.playerPosition).toEqual(trace.to);
  });

  it.each([
    [1, 8],
    [2, undefined],
  ] as const)('resolves the purple splash at pre-move distance %d', (distance, damage) => {
    // G:t22 and I:t26 show adjacent damage even though the player moves on the impact tick.
    const engine = setup({
      start: 'phase-two-combat',
      tile: [32, 21],
      roll: () => 0,
    });
    advance(engine, 3);
    advance(engine, 11, [32 + distance, 21]);
    advance(engine, 12, [32, 21]);
    const splash = engine.getDamageHistory().find(({ source }) => source === 'Verzik purple projectile');
    expect(splash?.effectiveDamage).toBe(damage);
    expect(splash?.tick).toBe(damage === undefined ? undefined : 12);
  });

  it('locks the urn to the pre-movement tile and checks ranged prayer on landing', () => {
    const engine = setup({ start: 'phase-two-combat', tile: [32, 21], roll: () => 0.9 });
    advance(engine, 3);
    expect(cue(engine)[0]?.projectiles[0]).toMatchObject({
      spotAnimId: 1583,
      target: { kind: 'tile', position: [32, 21] },
      endDelayCycles: 90,
    });
    advance(engine, 5);
    engine.applyAction({ type: 'protectionPrayer', prayer: PrayerType.ProtectRange });
    advance(engine, 6, [32, 20]);
    expect(engine.getDamageHistory()[0]).toMatchObject({ source: 'Verzik urnbomb', tick: 6, effectiveDamage: 24 });
    expect(engine.playerPosition).toEqual([32, 20]);
  });

  it('returns an urnbomb to Vengeance', () => {
    const engine = setup({ start: 'phase-two-combat', tile: [32, 21], roll: () => 0.9 });
    advance(engine, 5);
    const player = engine['worldState'].getPlayer()!;
    player.combatTimers = { ...player.combatTimers, vengeanceActive: true };
    advance(engine, 6);
    const urn = engine.getDamageHistory().find(({ source }) => source === 'Verzik urnbomb')!;
    expect(player.combatTimers.vengeanceActive).toBe(false);
    expect(engine['worldState'].pendingHits).toContainEqual(
      expect.objectContaining({
        targetId: VERZIK_ACTOR_ID,
        recoil: true,
        rolledDamage: Math.floor(urn.effectiveDamage * 0.75),
      }),
    );
  });

  it('casts lightning after four urns and crosses into Phase 3 on defeat', () => {
    const trace = PHASE_THREE_TRANSITION_RESTORE;
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      tile: [32, 22],
      roll: () => 0.9,
    });
    engine.setPlayerStats(
      createStatsFromBaseLevels({
        attack: 99,
        strength: 99,
        defence: 99,
        ranged: 99,
        magic: 99,
        prayer: trace.prayerLevel,
        hitpoints: 99,
        agility: 99,
      }),
    );
    engine.setInventory([{ id: trace.itemId }]);
    for (const t of [3, 7, 11, 15]) {
      advance(engine, t);
      expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1583);
    }
    advance(engine, 19);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1585);
    engine['worldState'].getPlayer()!.specialAttack.energy = 40;
    engine.setBossHp(0);
    advance(engine, 21);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8373, untargetable: true })]);
    const restoreTick = 19 + trace.restore - trace.defeat;
    advance(engine, restoreTick - 1);
    engine.prayerState.points = trace.before;
    engine.queueItemAction(0);
    advance(engine, restoreTick);
    expect(engine.prayerState.points).toBe(trace.after);
    advance(engine, 25);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8374, hp: 2625 })]);
    expect(engine.getLastTickEvents()).toContainEqual(
      expect.objectContaining({
        type: 'overhead_text',
        anchor: { kind: 'actor', actorId: BOSS },
        overheadText: 'Behold my true nature!',
      }),
    );
    expect(engine.getState().specialAttack.energy).toBe(40);
    advance(engine, 30);
    expect(cue(engine)).toEqual([]);
    advance(engine, 31);
    expect(cue(engine)[0]?.animations[0].actorId).toBe(BOSS);
  });

  it('keeps lightning on schedule when a still-marked tile skips an urn', () => {
    const { turns, impact, damage } = SOLO_LIGHTNING_AFTER_MISSED_MARK;
    const engine = setup({
      start: 'phase-two-combat',
      tile: [...turns[0].tile],
      mechanics: { infiniteHealth: true },
      roll: () => 0.5,
    });
    const player = engine['worldState'].getPlayer()!;
    const offset = 3 - turns[0].tick;
    for (const { tick, tile, projectile } of turns) {
      advance(engine, tick + offset - 1);
      player.position = [...tile];
      advance(engine, tick + offset);
      const projectiles = cue(engine).flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
      expect(projectiles).toEqual(projectile === null ? [] : [projectile]);
    }
    advance(engine, impact + offset);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ source: 'Verzik lightning', tick: impact + offset, effectiveDamage: damage }),
    );
  });

  it('can open with ten normal attacks before the first purple cast', () => {
    const trace = SOLO_PURPLE_OPENER;
    let random = 0.9;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => random });
    const purple = 3 + trace.purple - trace.firstAttack;
    for (let tick = 3; tick < purple; tick += 4) {
      advance(engine, tick);
      expect(cue(engine).flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId))).not.toContain(
        1586,
      );
    }
    random = 0.1;
    advance(engine, purple);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1586 }),
    );
  });

  it.each([
    [0.3, true],
    [0.34, false],
  ])('casts the opening purple on a one-in-three draw (%s)', (roll, purple) => {
    // Blert.io, 250 Normal Mode recordings reaching Verzik, 50 per scale, archived 2026-12-18: the first
    // eligible turn is purple in 19/49 solo and 20/50 duo openings.
    const engine = setup({
      start: 'phase-two-combat',
      tile: [35, 26],
      mechanics: { infiniteHealth: true },
      roll: () => roll,
    });
    advance(engine, 3);
    expect(
      cue(engine)
        .flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId))
        .includes(1586),
    ).toBe(purple);
  });

  it('allows a repeat purple cast after twenty intervening attacks', () => {
    const trace = SOLO_PURPLE_REPEAT;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.1 });
    advance(engine, 3);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1586 }),
    );
    advance(engine, 9);
    // Use the state after a poison transfer to isolate the attack cooldown.
    const world = engine['worldState'];
    expect(world.getNpc('verzik-athanatos')).toBeTruthy();
    world.removeActor('verzik-athanatos');
    const repeat = 3 + trace.nextPurple - trace.purple;
    for (let tick = 3 + 2 * trace.interval; tick < repeat; tick += trace.interval) {
      advance(engine, tick);
      expect(cue(engine).flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId))).not.toContain(
        1586,
      );
    }
    advance(engine, repeat);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1586 }),
    );
  });

  it('spends the purple cooldown turn while an earlier urn still marks the tile', () => {
    const trace = SOLO_PURPLE_REPEAT_WITH_URN_SKIP;
    let roll = 0.9;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => roll });
    // Two urn turns at t410 and t414 preceded this purple.
    const offset = 3 - (trace.purple - 8);
    const purple = trace.purple + offset;
    advance(engine, purple - 1);
    roll = 0.1;
    advance(engine, purple);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId))).toContain(1586);
    advance(engine, purple + 6);
    engine['worldState'].removeActor('verzik-athanatos');
    const marked = trace.marked + offset;
    const skipped = trace.skipped + offset;
    advance(engine, marked - 7);
    advance(engine, marked, [...trace.tile]);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1583 }),
    );
    advance(engine, skipped);
    expect(cue(engine)).toEqual([]);
    const repeat = trace.nextPurple + offset;
    advance(engine, repeat - 1, SIDE);
    advance(engine, repeat, SIDE);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1586 }),
    );
  });

  it('heals from Athanatos on attack slots and pauses while the Matomenos spawn', () => {
    let random = 0;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => random });
    engine.setBossHp(1500);
    advance(engine, 3);
    random = 0.9;
    const spawn = 9;
    advance(engine, spawn);
    expect(VERZIK_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === 8384)?.spawnSeqId).toBe(
      ATHANATOS_HEAL_CAPTURE.spawnSequence,
    );
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ npcTypeId: 8384 }));
    advance(engine, spawn + 1);
    expect(engine.getState().npcs[0].hp).toBe(1500);
    advance(engine, spawn + ATHANATOS_HEAL_CAPTURE.healTick - ATHANATOS_HEAL_CAPTURE.spawnTick);
    expect(engine.getState().npcs[0].hp).toBe(1511);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining(ATHANATOS_HEAL_CAPTURE.projectile),
    );
    engine.setBossHp(900);
    const redSpawn = 15;
    const resumes = redSpawn + MATOMENOS_CAPTURE.nextVerzikAttack - MATOMENOS_CAPTURE.spawnTick;
    advance(engine, resumes - 1);
    expect(engine.getState().npcs[0].hp).toBe(900);
    advance(engine, resumes);
    expect(engine.getState().npcs[0].hp).toBe(911);
  });

  it('transfers a surviving Matomenos’s remaining HP two ticks before removing it', () => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, 3);
    const red = engine.getState().npcs.find(({ npcTypeId }) => npcTypeId === 8385);
    expect(red).toMatchObject({ hp: MATOMENOS_CAPTURE.trioHp });
    const trace = MATOMENOS_LOW_HP_CAPTURE;
    const redActor = engine['worldState'].getNpc(red!.id)!;
    const lastHit = 3 + trace.lastHit - trace.spawn;
    advance(engine, lastHit - 1);
    queuePlayerHit(engine, redActor, lastHit, trace.totalDamage);
    advance(engine, 42);
    expect(redActor.vitals.hp).toBe(trace.healed);
    expect(engine.getState().npcs[0].hp).toBe(900);
    advance(engine, 43);
    expect(cue(engine).flatMap((event) => event.animations)).toContainEqual(
      expect.objectContaining({ actorId: red?.id, clipId: 'absorb' }),
    );
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining(MATOMENOS_CAPTURE.projectile),
    );
    expect(VERZIK_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === 8385)?.spawnSeqId).toBe(
      MATOMENOS_CAPTURE.spawnSequence,
    );
    expect(engine.getState().npcs[0].hp).toBe(900 + trace.healed);
    advance(engine, 44);
    expect(engine.getState().npcs.some(({ id }) => id === red?.id)).toBe(true);
    advance(engine, 45);
    expect(engine.getState().npcs.some(({ id }) => id === red?.id)).toBe(false);
  });

  it('heals Verzik through the tenth tick after summoning Matomenos', () => {
    const trace = MATOMENOS_HEALING_WINDOW;
    const engine = setup({ start: 'phase-two-combat', roll: () => 0.9 });
    const spawn = 3;
    const offset = spawn - trace.spawn;
    engine.setBossHp(900);
    const boss = engine['worldState'].getNpc(VERZIK_ACTOR_ID)!;
    for (const { tick, amount, hpDelta } of trace.impacts) {
      advance(engine, tick + offset - 1);
      const previousHp = boss.vitals.hp;
      queuePlayerHit(engine, boss, tick + offset, amount);
      advance(engine, tick + offset);
      expect(boss.vitals.hp - previousHp).toBe(hpDelta);
    }
    expect(engine.getState().npcs.find(({ npcTypeId }) => npcTypeId === 8385)?.spawnTick).toBe(spawn);
  });

  // A hit is absorbed by the tick it lands on, so a slower attack counts again sooner.
  it.each([
    { name: 'a whip', weapon: 4151, delay: 1 },
    { name: 'a trident', weapon: 11905, delay: 3 },
  ])('projects damage with $name again from the launch that lands after the last healing tick', ({ weapon, delay }) => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0 });
    engine.setBossHp(900);
    engine.setEquipment({ weapon });
    const spawn = 3;
    // "summon +10 heals, +11 takes damage again" (RED_HEALING_END_OFFSET).
    const until = spawn + 11;
    advance(engine, spawn);
    const counts: number[] = [];
    for (let tick = spawn + 1; tick <= until + 1; tick++) {
      advance(engine, tick);
      if ((engine.getAdjustedTheoreticalDps()?.maxHit ?? 0) > 0) counts.push(tick);
    }
    expect(counts[0]).toBe(until - delay);
    // The attack itself takes that long to land.
    engine.applyAction({ type: 'attackTarget', targetId: VERZIK_ACTOR_ID });
    const launched = () => engine['worldState'].pendingHits.find(({ sourceId }) => sourceId === 'player');
    while (launched() === undefined && engine.currentTick < until + 8) advance(engine, engine.currentTick + 1);
    const hit = launched();
    expect(hit && hit.impactTick - hit.launchTick).toBe(delay);
  });

  it('starts the Matomenos wandering three ticks after spawning and stops it at absorption', () => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0 });
    engine.setBossHp(900);
    const red = () => engine.getState().npcs.find(({ spawnTick, npcTypeId }) => npcTypeId === 8385 && spawnTick === 3)!;
    const firstStep = 3 + MATOMENOS_CAPTURE.firstStepTick - MATOMENOS_CAPTURE.spawnTick;
    advance(engine, 2);
    expect(engine.getAdjustedTheoreticalDps()?.maxHit).toBeGreaterThan(0);
    advance(engine, firstStep - 1);
    expect(red().position).toEqual([27, 26]);
    // Every hit on her heals her while they are up, so an attack projects as none.
    expect(engine.getAdjustedTheoreticalDps()).toMatchObject({ maxHit: 0, dps: 0 });
    advance(engine, firstStep);
    expect(red().position).toEqual([26, 25]);
    const absorb = 3 + MATOMENOS_CAPTURE.absorbTick - MATOMENOS_CAPTURE.spawnTick;
    while (engine.currentTick < absorb - 1) {
      advance(engine, engine.currentTick + 1);
      expect(Math.max(Math.abs(red().position[0] - 27), Math.abs(red().position[1] - 26))).toBeLessThanOrEqual(3);
    }
    const lastTile = red().position;
    advance(engine, absorb + 1);
    expect(red().position).toEqual(lastTile);
    const animationTick = Math.max(absorb, (engine['worldState'].getNpc(red().id)?.lastStepTick ?? 0) + 3);
    advance(engine, animationTick + MATOMENOS_CAPTURE.despawnTick - MATOMENOS_CAPTURE.absorbTick);
    expect(red()).toBeUndefined();
  });

  it('transfers health before playing the exit animation when Matomenos has just moved', () => {
    const trace = MATOMENOS_MOVING_ABSORPTION;
    const offset = 3 - trace.spawn;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, trace.lastStep + offset);
    const world = engine['worldState'];
    const red = world.getNpcs().find(({ npcTypeId }) => npcTypeId === 8385)!;
    red.lastStepTick = engine.currentTick;
    queuePlayerHit(engine, red, trace.transfer + offset + 1);
    const animationClips = () => cue(engine).flatMap(({ animations }) => animations.map(({ clipId }) => clipId));
    advance(engine, trace.transfer + offset);
    expect(animationClips()).not.toContain('absorb');
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining(MATOMENOS_CAPTURE.projectile),
    );
    expect(world.getNpc(VERZIK_ACTOR_ID)?.vitals.hp).toBe(900 + red.vitals.hp);
    advance(engine, trace.animation + offset - 1);
    expect(red.alive).toBe(true);
    expect(animationClips()).not.toContain('absorb');
    advance(engine, trace.animation + offset);
    expect(animationClips()).toContain('absorb');
    advance(engine, trace.removal + offset - 1);
    expect(world.getNpc(red.id)).toBe(red);
    advance(engine, trace.removal + offset);
    expect(world.getNpc(red.id)).toBeNull();
  });

  it('retains a killed Matomenos through its delayed death animation without healing Verzik', () => {
    const trace = MATOMENOS_KILL;
    const offset = 18 - trace.lethal;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, trace.lethal + offset - 1);
    const world = engine['worldState'];
    const red = world.getNpcs().find(({ npcTypeId }) => npcTypeId === 8385)!;
    red.lastStepTick = trace.lastStep + offset;
    queuePlayerHit(engine, red, trace.lethal + offset);
    advance(engine, trace.lethal + offset);
    expect(red.vitals.hp).toBe(0);
    expect(red.deathAnimationTick).toBe(trace.animation + offset);
    expect(VERZIK_RENDER_CONFIG.preloadNpcTypes?.find(({ npcTypeId }) => npcTypeId === 8385)?.deathSeqId).toBe(8097);
    advance(engine, trace.removal + offset - 1);
    expect(world.getNpc(red.id)).toBe(red);
    advance(engine, trace.removal + offset);
    expect(world.getNpc(red.id)).toBeNull();
    expect(world.getNpc(VERZIK_ACTOR_ID)?.vitals.hp).toBe(900);
  });

  it('dismisses the living Matomenos on the Phase 2 death sequence without a transfer', () => {
    const trace = MATOMENOS_PHASE_END;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, 3);
    const offset = engine.currentTick - trace.defeat;
    engine.setBossHp(0);
    advance(engine, trace.removal + offset - 1);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ npcTypeId: 8385, untargetable: true }));
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toEqual([]);
    advance(engine, trace.removal + offset);
    expect(engine.getState().npcs).toEqual([expect.objectContaining({ npcTypeId: 8373 })]);
  });

  it('lets blood delay a due lightning cast without resetting the urn count', () => {
    // A:t176 is a lightning after four urns, a red summon, a bounce and two blood casts.
    let random = 0.75;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => random });
    engine.setBossHp(900);
    for (const t of [15, 19, 23, 27]) {
      advance(engine, t);
      expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1583);
    }
    random = 0.749;
    advance(engine, 31);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1591);
    random = 0.75;
    advance(engine, 35);
    expect(cue(engine)[0]?.projectiles[0].spotAnimId).toBe(1585);
  });

  it('carries the solo lightning rotation across consecutive Matomenos summons', () => {
    const trace = SOLO_POST_RED_LIGHTNING_ROTATION;
    let random = 0.9;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => random });
    engine.setBossHp(900);
    const offset = 3 - trace.previousRed;
    const firstBolt = trace.turns[0][0];
    const lastBolt = trace.turns[trace.turns.length - 1][0];
    const turns = new Map<number, (typeof trace.turns)[number][1]>(trace.turns);
    const projectileIds = { blood: 1591, lightning: 1585, urn: 1583 };
    // Four opening urns prime the first bolt. The footage supplies the turns from there.
    advance(engine, firstBolt + offset - 1);
    for (let tick = firstBolt; tick <= lastBolt; tick++) {
      const turn = turns.get(tick);
      random = turn === 'blood' ? 0.1 : 0.9;
      advance(engine, tick + offset);
      const visuals = cue(engine);
      expect(visuals.some(({ animations }) => animations.some(({ clipId }) => clipId === 'reds'))).toBe(
        turn === 'reds',
      );
      const projectiles = visuals
        .flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId))
        .filter((id) => id === 1583 || id === 1585 || id === 1591);
      expect(projectiles).toEqual(turn && turn !== 'reds' ? [projectileIds[turn]] : []);
    }
  });

  it.each(
    SOLO_LIGHTNING_DAMAGE.map((capture, index) => ({ ...capture, roll: (index + 0.5) / SOLO_LIGHTNING_DAMAGE.length })),
  )('lands the solo lightning hit of $damage from the recorded launch tile', (trace) => {
    let random = 0.9;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => random });
    advance(engine, 18);
    engine['worldState'].getPlayer()!.position = [...trace.target];
    advance(engine, 19);
    const flightTicks = trace.impact - trace.cast;
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1585, endDelayCycles: 30 * flightTicks }),
    );
    random = trace.roll;
    const landing = 19 + flightTicks;
    advance(engine, landing - 1, [...trace.impactTile]);
    expect(engine.playerPosition).toEqual(trace.impactTile);
    expect(engine.getDamageHistory().find(({ source }) => source === 'Verzik lightning')).toBeUndefined();
    advance(engine, landing);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: landing, source: 'Verzik lightning', effectiveDamage: trace.damage }),
    );
  });

  it.each([
    { roll: 0, expected: 6 },
    { roll: 0.99, expected: 8 },
  ])('reduces the solo lightning roll to $expected with insulated boots', ({ roll, expected }) => {
    let random = 0.9;
    const tile: Coordinate = [32, 22];
    const engine = setup({ start: 'phase-two-combat', tile, mechanics: { infiniteHealth: true }, roll: () => random });
    engine.setEquipment({ boots: 7159 });
    advance(engine, 20);
    random = roll;
    advance(engine, 21);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: 21, source: 'Verzik lightning', effectiveDamage: expected }),
    );
  });

  it.each([
    { foodTick: 20, splat: 14, hpAfter: 10 },
    { foodTick: 21, splat: 2, hpAfter: 22 },
  ])('uses the previous tick HP cap for lightning with food on tick $foodTick', ({ foodTick, splat, hpAfter }) => {
    const south: Coordinate = [32, 22];
    const farther: Coordinate = [32, 21];
    const engine = setup({ start: 'phase-two-combat', tile: south, roll: () => 0.99 });
    for (const tick of [3, 7, 11, 15]) {
      advance(engine, tick - 1, south);
      advance(engine, tick);
      advance(engine, tick + 2, farther);
    }
    advance(engine, 18, south);
    const player = engine['worldState'].getPlayer()!;
    // The recorded late tick-eat starts with 2 HP and shows a 2 splat.
    // https://www.youtube.com/watch?v=DfWGqABnUmQ&t=5573s
    player.vitals.hp = player.stats.hitpoints.current = 2;
    advance(engine, foodTick - 1);
    engine.setInventory([{ id: 13441 }]); // Anglerfish.
    engine.queueItemAction(0);
    advance(engine, 21);
    expect(engine.getDamageHistory()).toEqual([
      // The engine caps the full roll at the previous tick's HP (its tick-eat cap).
      expect.objectContaining({ tick: 21, source: 'Verzik lightning', baseDamage: 14, effectiveDamage: splat }),
    ]);
    expect(player.vitals.hp).toBe(hpAfter);
  });

  it('holds the attack slot between a Matomenos transfer and the next red summon', () => {
    const observed = MATOMENOS_CAPTURE;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    const offset = 3 - observed.spawnTick;
    advance(engine, observed.absorbTick + offset);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toEqual([
      expect.objectContaining(MATOMENOS_CAPTURE.projectile),
    ]);
    expect(engine.getLastTickEvents().filter(({ type }) => type === 'player_forced_move')).toEqual([]);
    advance(engine, observed.nextSpawnTick + offset);
    expect(cue(engine).flatMap(({ animations }) => animations)).toEqual([
      expect.objectContaining({ actorId: VERZIK_ACTOR_ID, clipId: 'reds' }),
    ]);
  });

  it('keeps the bounce when a hit crosses the threshold on its windup tick', () => {
    const trace = MATOMENOS_THRESHOLD_CAPTURE;
    const engine = setup({ start: 'phase-two-combat', tile: [30, 25], mechanics: { infiniteHealth: true } });
    engine.setBossHp(930);
    const boss = engine['worldState'].getNpc(VERZIK_ACTOR_ID)!;
    queuePlayerHit(engine, boss, 3, 20);
    advance(engine, 3);
    expect(boss.vitals.hp).toBe(910);
    expect(cue(engine).flatMap(({ animations }) => animations)).toEqual([
      expect.objectContaining({ actorId: VERZIK_ACTOR_ID, clipId: 'bounce' }),
    ]);
    advance(engine, 3 + trace.red - trace.bounce);
    expect(cue(engine).flatMap(({ animations }) => animations)).toEqual([
      expect.objectContaining({ actorId: VERZIK_ACTOR_ID, clipId: 'reds' }),
    ]);
  });

  it('reduces the purple Athanatos HP on a direct hit and recovers its health bar', () => {
    const observed = ATHANATOS_DIRECT_HIT;
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0 });
    advance(engine, 9);
    const purple = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8384)!;
    const offset = engine.currentTick - observed.spawnTick;
    const impact = observed.hitTick + offset;
    // Controlled raw inputs exercise the reduction. Only the splats and bar are recorded.
    for (const damage of [10, 10, 5]) queuePlayerHit(engine, purple, impact, damage);
    const healthBar = () => Math.floor((purple.vitals.hp / purple.vitals.maxHp) * 30);
    advance(engine, impact);
    expect(purple.vitals.maxHp - purple.vitals.hp).toBe(observed.hits.reduce((sum, hit) => sum + hit, 0));
    expect(healthBar()).toBe(observed.bars[0]);
    advance(engine, observed.recoveryTick + offset);
    expect(healthBar()).toBe(observed.bars[1]);
  });

  it.each([PrayerType.ProtectRange, PrayerType.ProtectMagic])('splashes blood without healing on %s', (prayer) => {
    const observed = BLOOD_SPLASH_CAPTURE;
    const rolls: number[] = [];
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      roll: () => rolls.shift() ?? 0.9,
    });
    engine.setBossHp(900);
    advance(engine, 14);
    const prayerBeforeCast = engine.prayerState.points;
    engine.applyAction({ type: 'protectionPrayer', prayer });
    rolls.push(0.2, 0.999, 0.9);
    advance(engine, 15);
    expect(engine.prayerState.points).toBe(prayerBeforeCast);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1591 }),
    );
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toEqual([
      { ...observed.graphic, target: { kind: 'attached', actorId: 'player' } },
    ]);
    const impactTick = 15 + observed.impact - observed.cast;
    advance(engine, impactTick);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({ tick: impactTick, source: 'Verzik blood spell', effectiveDamage: observed.damage }),
    );
    expect(engine.getState().npcs.find(({ id }) => id === VERZIK_ACTOR_ID)?.hp).toBe(900);
  });

  it.each(BLOOD_IMPACTS)('drains $prayerDrain prayer at blood windup and heals $healing at impact', (capture) => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.46 });
    engine.setBossHp(900);
    const protectedPrayer = PrayerType.ProtectMagic;
    const otherPrayer = PrayerType.ProtectRange;
    advance(engine, 14);
    const prayerBeforeCast = engine.prayerState.points;
    engine.applyAction({ type: 'protectionPrayer', prayer: capture.protectedAtCast ? protectedPrayer : otherPrayer });
    advance(engine, 15);
    expect(engine.prayerState.points).toBe(prayerBeforeCast - capture.prayerDrain);
    const flight = cue(engine).flatMap(({ projectiles }) => projectiles);
    expect(flight).toContainEqual(expect.objectContaining({ spotAnimId: 1591, endDelayCycles: 60 }));
    expect(cue(engine).flatMap(({ graphics }) => graphics)).toEqual([
      {
        ...BLOOD_IMPACT_GRAPHIC,
        target: { kind: 'attached', actorId: 'player' },
      },
    ]);
    expect(engine.getState().npcs.find(({ id }) => id === VERZIK_ACTOR_ID)?.hp).toBe(900);
    engine.applyAction({ type: 'protectionPrayer', prayer: capture.protectedAtCast ? otherPrayer : protectedPrayer });
    advance(engine, 17);
    expect(engine.getDamageHistory()).toContainEqual(
      expect.objectContaining({
        tick: 17,
        source: 'Verzik blood spell',
        effectiveDamage: capture.damage,
        prayedCorrectly: capture.protectedAtCast,
      }),
    );
    expect(engine.getState().npcs.find(({ id }) => id === VERZIK_ACTOR_ID)?.hp).toBe(900 + capture.healing);
  });

  describe('prayer timing', () => {
    /** Protect from Magic as each tick's input band leaves it, keyed by tick; unlisted ticks keep it. */
    type Schedule = Readonly<Record<number, PrayerType | null>>;
    const run = (engine: SimulationEngine, last: number, schedule: Schedule) => {
      while (engine.currentTick < last) {
        const tick = engine.currentTick + 1;
        if (Object.hasOwn(schedule, tick)) engine.queueProtectionPrayer(schedule[tick]);
        advance(engine, tick);
      }
    };
    const hit = (engine: SimulationEngine, source: string) =>
      engine.getDamageHistory().filter((entry) => entry.source === source);

    // The 0.46 draws cast blood on tick 15 (the projectile leaves 21 cycles in) to land on 17, rolling 21.
    const BLOOD_WINDUP = 15;
    const BLOOD_IMPACT = 17;
    const blood = (schedule: Schedule) => {
      const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.46 });
      engine.setBossHp(900);
      // The encounter's drains, apart from the prayers' own upkeep.
      const drains: [tick: number, points: number][] = [];
      const applyDelta = engine['applyPrayerPointsDelta'].bind(engine);
      engine['applyPrayerPointsDelta'] = (delta: number) => {
        drains.push([engine.currentTick, -delta]);
        applyDelta(delta);
      };
      run(engine, BLOOD_WINDUP, schedule);
      expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
        expect.objectContaining({ spotAnimId: 1591, startDelayCycles: 21 }),
      );
      run(engine, BLOOD_IMPACT, schedule);
      const [splat] = hit(engine, 'Verzik blood spell');
      return {
        drains,
        damage: splat?.effectiveDamage,
        prayedCorrectly: splat?.prayedCorrectly,
        tick: splat?.tick,
        healing: engine.getState().npcs.find(({ id }) => id === VERZIK_ACTOR_ID)!.hp - 900,
      };
    };
    const [protectedBlood, unprotectedBlood] = BLOOD_IMPACTS;

    it.each([
      ['on before the windup, off after the launch', { 10: PrayerType.ProtectMagic, 16: null }],
      ['on during the windup tick, off on the impact tick', { 15: PrayerType.ProtectMagic, 17: null }],
    ] as const)('protects from blood with Protect from Magic %s', (_, schedule) => {
      expect(blood(schedule)).toEqual({
        drains: [[BLOOD_WINDUP, protectedBlood.prayerDrain]],
        damage: protectedBlood.damage,
        prayedCorrectly: true,
        tick: BLOOD_IMPACT,
        healing: protectedBlood.healing,
      });
    });

    it.each([
      ['turned on after the launch', { 16: PrayerType.ProtectMagic }],
      ['turned on on the impact tick', { 17: PrayerType.ProtectMagic }],
      ['turned off during the windup tick', { 10: PrayerType.ProtectMagic, 15: null }],
      [
        'swapped from Protect from Missiles after the launch',
        { 10: PrayerType.ProtectRange, 16: PrayerType.ProtectMagic },
      ],
    ] as const)('does not protect from blood with Protect from Magic %s', (_, schedule) => {
      expect(blood(schedule)).toEqual({
        drains: [],
        damage: unprotectedBlood.damage,
        prayedCorrectly: false,
        tick: BLOOD_IMPACT,
        healing: unprotectedBlood.healing,
      });
    });

    // The 0.9 draws throw an urn at (32,21) on tick 3 to land on 6, rolling 48 (24 behind Protect from Missiles).
    const URN_WINDUP = 3;
    const URN_IMPACT = 6;
    const urn = (schedule: Schedule) => {
      const engine = setup({
        start: 'phase-two-combat',
        tile: [32, 21],
        mechanics: { infiniteHealth: true },
        roll: () => 0.9,
      });
      run(engine, URN_WINDUP, schedule);
      expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
        expect.objectContaining({ spotAnimId: 1583, startDelayCycles: 21 }),
      );
      run(engine, URN_IMPACT, schedule);
      return hit(engine, 'Verzik urnbomb').map(({ tick, effectiveDamage, prayedCorrectly }) => ({
        tick,
        effectiveDamage,
        prayedCorrectly,
      }));
    };

    it.each([
      ['turned on after the launch', { 4: PrayerType.ProtectRange }],
      ['turned on on the impact tick', { 6: PrayerType.ProtectRange }],
      ['swapped from Protect from Magic after the launch', { 1: PrayerType.ProtectMagic, 5: PrayerType.ProtectRange }],
    ] as const)('halves an urn with Protect from Missiles %s', (_, schedule) => {
      expect(urn(schedule)).toEqual([{ tick: URN_IMPACT, effectiveDamage: 24, prayedCorrectly: true }]);
    });

    it.each([
      ['on at the launch, off after it', { 3: PrayerType.ProtectRange, 5: null }],
      ['on before the launch, off on the impact tick', { 1: PrayerType.ProtectRange, 6: null }],
      [
        'on before the launch, swapped to Protect from Magic in flight',
        { 1: PrayerType.ProtectRange, 4: PrayerType.ProtectMagic },
      ],
    ] as const)('takes a full urn with Protect from Missiles %s', (_, schedule) => {
      expect(urn(schedule)).toEqual([{ tick: URN_IMPACT, effectiveDamage: 48, prayedCorrectly: false }]);
    });
  });
});

describe('Verzik practice jumps after a scripted kill', () => {
  it('drops a Phase 3 defeat when a jump to P2 replaces the defeated boss on the same tick', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    advance(engine, 2);
    engine.setBossHp(0);
    expect(
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-two-combat' }),
    ).toBe(true);
    // A won run stops ticking, so step only while the run is still active.
    for (let tick = 3; tick <= 20 && engine.getState().encounterOutcome.phase === 'active'; tick++) {
      advance(engine, tick);
    }
    expect(engine.getState().encounterOutcome.phase).toBe('active');
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id: VERZIK_ACTOR_ID, npcTypeId: 8372 }));
  });

  it('keeps the new Enrage boss alive when the jump follows a scripted kill', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    advance(engine, 2);
    engine.setBossHp(0);
    expect(engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' })).toBe(true);
    let deathSounds = 0;
    for (let tick = 3; tick <= 12 && engine.getState().encounterOutcome.phase === 'active'; tick++) {
      advance(engine, tick);
      deathSounds += engine.getLastTickEvents().filter(({ type }) => type === VERZIK_DEATH_SOUND_EVENT).length;
    }
    expect(deathSounds).toBe(0);
    const boss = engine['worldState'].getNpc(BOSS);
    expect(boss).toMatchObject({ npcTypeId: 8374, alive: true, vitals: { maxHp: 2625 } });
    expect(boss!.vitals.hp).toBeGreaterThanOrEqual(525);
    expect(engine.getState().npcs.some(({ npcTypeId }) => npcTypeId === VERZIK_DEATH_FORM_NPC_ID)).toBe(false);
    expect(engine.getState().encounterOutcome.phase).toBe('active');
  });
});

const GHOST_THRALL = THRALL_VARIANTS.find(({ kind, tier }) => kind === 'ghost' && tier === 'greater')!;

function queueThrallHit(engine: SimulationEngine, target: NpcActor, impactTick: number, damage: number): void {
  const world = engine['worldState'];
  const thrall =
    world.getNpc('thrall-0') ??
    createThrallActor({ variant: GHOST_THRALL, position: [20, 16], tick: 0, durationTicks: 500, ownerId: 'player' });
  if (!world.getNpc(thrall.id)) world.registerNpc(thrall);
  enqueueEnginePendingHit(engine, {
    sourceId: thrall.id,
    targetId: target.id,
    creditedToId: 'player',
    sourceDeathPolicy: 'persist',
    launchTick: engine.currentTick,
    impactTick,
    style: 'magic',
    attackKind: 'magic_fire',
    rolledDamage: damage,
    accuracySucceeded: true,
  });
}

describe('Verzik target rules on thrall hits', () => {
  it('heals Phase 2 Verzik from a thrall hit during the Reds absorption', () => {
    const engine = setup({ start: 'phase-two-combat', roll: () => 0.9 });
    engine.setBossHp(900);
    const boss = engine['worldState'].getNpc(VERZIK_ACTOR_ID)!;
    advance(engine, 5);
    queueThrallHit(engine, boss, 6, GHOST_THRALL.maxHit);
    advance(engine, 6);
    expect(boss.vitals.hp).toBe(900 + GHOST_THRALL.maxHit);
  });

  it('reduces a thrall hit on Athanatos to a fifth, at least one', () => {
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      tile: [...PURPLE_IMPACT.tile],
      roll: () => 0,
    });
    advance(engine, 11, [37, 24]);
    advance(engine, 13);
    const purple = engine['worldState'].getNpc('verzik-athanatos')!;
    // A greater thrall's maximum (thrallData.ts).
    queueThrallHit(engine, purple, 14, GHOST_THRALL.maxHit);
    advance(engine, 14);
    expect(purple.vitals.maxHp - purple.vitals.hp).toBe(1);
  });

  it('blocks a thrall hit on Phase 3 Verzik while the yellow charge protects her', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    prepareNextSpecial(engine, 'yellows');
    const windup = CAPTURES.opening.first;
    advance(engine, windup - 1);
    const boss = engine['worldState'].getNpc(BOSS)!;
    // Launched before the windup, landing during the charge.
    queueThrallHit(engine, boss, windup + 2, GHOST_THRALL.maxHit);
    advance(engine, windup);
    expect(cue(engine)[0]?.animations[0].clipId).toBe('yellow');
    advance(engine, windup + 2);
    expect(boss.vitals.hp).toBe(2625);
  });
});

function attackContext(engine: SimulationEngine): EncounterPlayerAttackContext {
  return { world: engine['worldState'], tickEvents: engine['tickEvents'] } as unknown as EncounterPlayerAttackContext;
}

/**
 * Phase 2 from the recorded purple (PURPLE_IMPACT), the first Athanatos alive at (36,21) and the run
 * advanced to `through`. Draws come from `roll`, 0 by default, so the first eligible turn casts purple.
 */
function athanatosReady({
  weapon = 5698,
  through = 15,
  roll = () => 0,
}: {
  weapon?: number;
  through?: number;
  roll?: () => number;
} = {}): SimulationEngine {
  const engine = setup({
    start: 'phase-two-combat',
    mechanics: { infiniteHealth: true },
    tile: [...PURPLE_IMPACT.tile],
    roll,
  });
  engine.setEquipment({ weapon }); // Dragon dagger(p++) by default.
  advance(engine, 11, [37, 24]);
  advance(engine, through);
  return engine;
}

/** Reports a player attack on the Athanatos straight to the encounter, isolating its accuracy and carrier. */
function reportAthanatosAttack(engine: SimulationEngine, info: Partial<EncounterPlayerAttackStartedInfo> = {}): void {
  (engine['encounter'] as VerzikEncounter).onPlayerAttackStarted(
    {
      tick: engine.currentTick,
      sourceId: 'player',
      targetId: 'verzik-athanatos',
      attackType: 'melee',
      attackKind: 'melee_stab',
      accurate: true,
      rolledDamage: 0,
      ...info,
    },
    attackContext(engine),
  );
}

/** Verzik's HP after the first boss attack following a mark at tick 15 (the transfer slot, tick 19). */
function verzikHpAfterTransferSlot(engine: SimulationEngine): number | undefined {
  advance(engine, 19);
  return engine.getState().npcs.find(({ id }) => id === VERZIK_ACTOR_ID)?.hp;
}

/** Whether Verzik casts purple (projectile 1586) on any tick from the next one through `last`. */
function castsPurpleThrough(engine: SimulationEngine, last: number): boolean {
  let cast = false;
  for (let tick = engine.currentTick + 1; tick <= last; tick++) {
    advance(engine, tick);
    cast ||= cue(engine).some(({ projectiles }) => projectiles.some(({ spotAnimId }) => spotAnimId === 1586));
  }
  return cast;
}

describe('Verzik Athanatos', () => {
  it.each([
    { hits: [false, true], transfers: true },
    { hits: [false, false], transfers: false },
  ])('marks on any accurate hit of a poisoned special ($hits)', ({ hits, transfers }) => {
    const engine = athanatosReady();
    const [first, ...rest] = hits;
    reportAthanatosAttack(engine, {
      accurate: first,
      additionalHits: rest.map((accurate) => ({ attackType: 'melee', accurate, rolledDamage: 0 })),
    });
    expect(verzikHpAfterTransferSlot(engine)).toBe(transfers ? 2625 - 65 : 2625);
  });

  it('transfers at most 75 poison', () => {
    // The top of the 65–75 estimate (Blert.io's 110 inferred solo transfers; facts spec, Lightning and Nylocas).
    let random = 0;
    const engine = athanatosReady({ roll: () => random });
    reportAthanatosAttack(engine);
    advance(engine, 18);
    random = 0.9999;
    expect(verzikHpAfterTransferSlot(engine)).toBe(2625 - 75);
  });

  it('regenerates only on its own ten-tick cycle, without the default NPC regeneration', () => {
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      tile: [...PURPLE_IMPACT.tile],
      roll: () => 0,
    });
    advance(engine, 11, [37, 24]);
    advance(engine, 12);
    const purple = engine['worldState'].getNpc('verzik-athanatos')!;
    const spawn = purple.spawnTick!;
    purple.vitals.hp = 50;
    advance(engine, spawn + 100);
    const atHundred = purple.vitals.hp;
    advance(engine, spawn + 102);
    expect(purple.vitals.hp).toBe(atHundred);
    advance(engine, spawn + 103);
    expect(purple.vitals.hp).toBe(atHundred + 2);
  });
});

describe('Verzik victory stats', () => {
  it('counts damage dealt to Phase 2 as well as Phase 3', () => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true } });
    const world = engine['worldState'];
    advance(engine, 1);
    queuePlayerHit(engine, world.getNpc(VERZIK_ACTOR_ID)!, 2, 100);
    advance(engine, 2);
    engine.setBossHp(0);
    let tick = 2;
    // The P2 defeat transitions to Phase 3 six ticks later.
    while (!world.getNpc(BOSS) && tick < 12) advance(engine, ++tick);
    const phaseThree = world.getNpc(BOSS);
    expect(phaseThree).toMatchObject({ npcTypeId: 8374, alive: true });
    queuePlayerHit(engine, phaseThree!, tick + 1, 2625);
    while (engine.getState().encounterOutcome.phase !== 'victory' && tick < 40) advance(engine, ++tick);
    expect(deriveVictoryStats(engine.getState())?.damageDealt).toBe(100 + 2625);
  });
});

describe('Verzik practice jumps and the player targeting', () => {
  it('drops a buffered special attack on the replaced boss', () => {
    const run = (jump: boolean) => {
      const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => 0.9 });
      engine.setEquipment({ weapon: 5698 }); // Dragon dagger(p++).
      advance(engine, 3);
      engine.applyAction({ type: 'specialAttackToggle' });
      engine.applyAction({ type: 'attackTarget', targetId: BOSS });
      if (jump) engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
      advance(engine, 6);
      return engine;
    };
    // Without the jump the special starts on the boss.
    expect(run(false).getState().specialAttack.energy).toBeLessThan(100);
    const jumped = run(true);
    expect(jumped.getState().specialAttack.energy).toBe(100);
    expect(jumped.getAttackTarget()).toBeNull();
    expect(jumped.getDamageHistory().some(({ source }) => source === 'PlayerAttack')).toBe(false);
  });

  it('draws the Enrage jump tornado from the seeded combat stream on the jump tick', () => {
    const spawnAt = (draw: number) => {
      const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => draw });
      advance(engine, 2);
      const player = engine.playerPosition;
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
      advance(engine, 3);
      const tornado = engine['worldState'].getNpc('verzik-tornado');
      expect(tornado?.spawnTick).toBe(3);
      expect(chebyshevDistance(tornado!.position, player)).toBeGreaterThanOrEqual(2);
      expect(chebyshevDistance(tornado!.position, player)).toBeLessThanOrEqual(8);
      return String(tornado!.position);
    };
    expect(spawnAt(0)).not.toBe(spawnAt(0.9999));
  });

  it("ends the player's ongoing attack on the replaced boss and keeps the cooldown", () => {
    const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setEquipment({ weapon: 5698 });
    engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, 2);
    expect(engine.getAttackTarget()).toBe(BOSS);
    const cooldownBefore = engine['combatSystem'].getNextAttackTick('player');
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'enrage' });
    advance(engine, 3);
    expect(engine.getAttackTarget()).toBeNull();
    expect(engine['combatSystem'].getNextAttackTick('player')).toBe(cooldownBefore);
  });

  it('keeps an engaged thrall off the boss a Phase 3 jump replaces', () => {
    const engine = setup({ mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const thrall = createThrallActor({
      variant: GHOST_THRALL,
      position: [30, 20],
      tick: 0,
      durationTicks: 500,
      ownerId: 'player',
    });
    (Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(engine, thrall);
    engine['thrallSystem'].onPlayerAttackStarted(BOSS, 0);
    advance(engine, 2);
    expect(thrall.state?.playerTargetId).toBe(BOSS);
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' });
    advance(engine, 16);
    expect(engine.getState().npcs).toContainEqual(expect.objectContaining({ id: BOSS, npcTypeId: 8374 }));
    // The thrall stays; only its memory of the old boss goes.
    expect(engine['worldState'].getNpc(thrall.id)).toBe(thrall);
    expect(thrall.state?.playerTargetId).toBeNull();
    expect(
      engine.getDamageHistory().filter(({ via, targetId, tick }) => via === 'thrall' && targetId === BOSS && tick > 3),
    ).toEqual([]);
  });

  it('keeps an engaged thrall off the P2 boss a jump brings back during the Phase 3 transition', () => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    const world = engine['worldState'];
    const thrall = createThrallActor({
      variant: GHOST_THRALL,
      position: [30, 20],
      tick: 0,
      durationTicks: 500,
      ownerId: 'player',
    });
    (Reflect.get(engine, 'spawnEncounterNpc') as (actor: NpcActor) => void).call(engine, thrall);
    advance(engine, 2);
    engine['thrallSystem'].onPlayerAttackStarted(VERZIK_ACTOR_ID, 2);
    engine.setBossHp(0);
    // The encounter, not the jump, removes the defeated P2 actor.
    let tick = 2;
    while (world.getNpc(VERZIK_ACTOR_ID) && tick < 10) advance(engine, ++tick);
    expect(world.getNpc(VERZIK_ACTOR_ID)).toBeNull();
    expect(thrall.state?.playerTargetId).toBe(VERZIK_ACTOR_ID);
    engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-two-combat' });
    const jumpTick = tick + 1;
    advance(engine, jumpTick);
    expect(world.getNpc(VERZIK_ACTOR_ID)).toMatchObject({ npcTypeId: 8372, alive: true });
    advance(engine, jumpTick + 16);
    expect(thrall.state?.playerTargetId).toBeNull();
    expect(
      engine
        .getDamageHistory()
        .filter(({ via, targetId, tick }) => via === 'thrall' && targetId === VERZIK_ACTOR_ID && tick >= jumpTick),
    ).toEqual([]);
  });
});

describe('Verzik Athanatos after a direct kill', () => {
  it('casts the next purple on the following turn and replaces the corpse when it lands', () => {
    const engine = setup({
      start: 'phase-two-combat',
      mechanics: { infiniteHealth: true },
      tile: [...PURPLE_IMPACT.tile],
      roll: () => 0,
    });
    advance(engine, 11, [37, 24]);
    advance(engine, 12);
    const first = engine['worldState'].getNpc('verzik-athanatos')!;
    // A real lethal hit: Athanatos takes a fifth of it.
    queuePlayerHit(engine, first, 13, first.vitals.hp * 5);
    advance(engine, 13);
    expect(first.alive).toBe(false);
    advance(engine, 15);
    expect(cue(engine).flatMap(({ projectiles }) => projectiles)).toContainEqual(
      expect.objectContaining({ spotAnimId: 1586 }),
    );
    let next: NpcActor | null = null;
    for (let tick = 16; tick <= 25 && !next?.alive; tick++) {
      advance(engine, tick);
      next = engine['worldState'].getNpc('verzik-athanatos');
    }
    expect(next).not.toBe(first);
    expect(next?.alive).toBe(true);
  });
});

describe('Verzik adds committed to their exit', () => {
  it.each(['player', 'thrall'] as const)('lets an exploding Nylocas finish its exit through a %s hit', (source) => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const world = engine['worldState'];
    const id = 'verzik-nylo-exiting';
    const nylo = nylocas(id, 8381, [43, 22], -1);
    nylo.debuffs = { boundUntilTick: 30 };
    world.registerNpc(nylo);
    advance(engine, 25);
    expect(nylo.untargetable).toBe(true);
    if (source === 'player') queuePlayerHit(engine, nylo, 26, 25);
    else queueThrallHit(engine, nylo, 26, 25);
    advance(engine, 26);
    expect(nylo.vitals.hp).toBe(18);
    advance(engine, 27);
    expect(world.getNpc(id)).toBe(nylo);
    advance(engine, 28);
    expect(world.getNpc(id)).toBeNull();
  });

  it.each(['player', 'thrall'] as const)('lets a transferring Athanatos finish its exit through a %s hit', (source) => {
    const engine = athanatosReady();
    reportAthanatosAttack(engine);
    advance(engine, 19);
    const purple = engine['worldState'].getNpc('verzik-athanatos')!;
    expect(purple.untargetable).toBe(true);
    const hp = purple.vitals.hp;
    if (source === 'player') queuePlayerHit(engine, purple, 20, hp * 5);
    else queueThrallHit(engine, purple, 20, hp * 5);
    advance(engine, 20);
    expect(purple.vitals.hp).toBe(hp);
    advance(engine, 22);
    expect(engine['worldState'].getNpc('verzik-athanatos')).toBeNull();
    // Not a kill: the purple cooldown stands, where a killed Athanatos lets the next turn cast again.
    expect(castsPurpleThrough(engine, 35)).toBe(false);
  });

  it('keeps an exploding Nylocas through Verzik’s death until its removal tick', () => {
    // verzik-normal.txt: Nylocas #44697 explodes at t2786, Verzik dies at t2788 and the del is at t2789.
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const world = engine['worldState'];
    // Spawned at -1, so its age-26 timeout blast lands on tick 25.
    const exploding = nylocas('verzik-nylo-exploding', 8383, [43, 22], -1);
    exploding.debuffs = { boundUntilTick: 30 };
    world.registerNpc(exploding);
    advance(engine, 24);
    const chasing = nylocas('verzik-nylo-chasing', 8381, [20, 30], 24);
    world.registerNpc(chasing);
    advance(engine, 25);
    expect(exploding.untargetable).toBe(true);
    advance(engine, 26);
    engine.setBossHp(0);
    advance(engine, 27);
    // A chasing add stays through her death animation (see below).
    expect(world.getNpc(chasing.id)).toBe(chasing);
    expect(world.getNpc(exploding.id)).toBe(exploding);
    advance(engine, 28);
    expect(world.getNpc(exploding.id)).toBeNull();
  });

  describe('a chasing Nylocas through Verzik’s death', () => {
    // Blert.io: chasing adds keep moving through her death animation and play their ordinary death
    // clip at the later of the morph and one tick after their last step, leaving two ticks into it.
    // Solo 28351297-6c72-49f2-b53d-5bac49536fd6: last step t1291, bat t1294, removed t1296. Five
    // e76277d2-671f-4108-80a0-064007ff3bee: last step t592, bat t593, removed t595.
    const DEATH = 10;
    const MORPH = DEATH + 2; // She stands still beside the player, so the bat comes two ticks after the kill.
    const run = ({ from = [43, 21] as Coordinate, holdFromMorph = false, neverSteps = false } = {}) => {
      const engine = setup({ tile: SIDE, mechanics: { infiniteHealth: true }, roll: () => 0.9 });
      const world = engine['worldState'];
      // Spawned at 0 and held until her death, so it is chasing, unfused, as she dies.
      const nylo = nylocas('verzik-nylo-chasing', 8381, from, 0);
      nylo.debuffs = { boundUntilTick: neverSteps ? 100 : DEATH };
      world.registerNpc(nylo);
      advance(engine, DEATH - 1);
      queuePlayerHit(engine, world.getNpc(BOSS)!, DEATH);
      const steps: number[] = [];
      const explodes: number[] = [];
      let removed: number | undefined;
      for (let tick = DEATH; tick <= MORPH + 4; tick++) {
        if (holdFromMorph && !neverSteps && tick === MORPH) nylo.debuffs = { boundUntilTick: 100 };
        const before = String(nylo.position);
        advance(engine, tick);
        if (String(nylo.position) !== before) steps.push(tick);
        const clips = cue(engine).flatMap(({ animations }) => animations);
        if (clips.some(({ actorId, clipId }) => actorId === nylo.id && clipId === 'explode')) explodes.push(tick);
        if (removed === undefined && world.getNpc(nylo.id) === null) removed = tick;
      }
      expect((engine['encounter'] as VerzikEncounter)['deathMorph']).toBeNull();
      return { nylo, steps, explodes, removed };
    };

    it('keeps chasing through the morph tick, then dies one tick later and leaves two after that', () => {
      const { nylo, steps, removed, explodes } = run();
      expect(steps).toEqual([DEATH, DEATH + 1, MORPH]);
      expect(nylo.alive).toBe(false);
      expect(nylo.deathAnimationTick).toBe(MORPH + 1);
      expect(removed).toBe(MORPH + 3);
      expect(explodes).toEqual([]);
    });

    it('dies on the morph when its last step was before it', () => {
      const { nylo, steps, removed } = run({ holdFromMorph: true });
      expect(steps).toEqual([DEATH, DEATH + 1]);
      expect(nylo.deathAnimationTick).toBe(MORPH);
      expect(removed).toBe(MORPH + 2);
    });

    it('dies on the morph when it never stepped (simulator choice)', () => {
      const { nylo, steps, removed } = run({ holdFromMorph: true, neverSteps: true });
      expect(steps).toEqual([]);
      expect(nylo.lastStepTick).toBeUndefined();
      expect(nylo.deathAnimationTick).toBe(MORPH);
      expect(removed).toBe(MORPH + 2);
    });

    it('lights no fuse on contact on her lethal tick', () => {
      // Its footprint two tiles east of the player: the step on the kill tick reaches cardinal contact.
      const { nylo, steps, explodes, removed } = run({ from: [SIDE[0] + 2, SIDE[1]] });
      expect(steps).toEqual([DEATH]);
      expect(nylo.state.explodesAt).toBeNull();
      expect(explodes).toEqual([]);
      expect(nylo.deathAnimationTick).toBe(MORPH);
      expect(removed).toBe(MORPH + 2);
    });

    it('lights no new fuse after her death (simulator choice)', () => {
      // Its footprint three tiles east of the player: contact comes on the step after the kill tick.
      const { nylo, steps, explodes, removed } = run({ from: [SIDE[0] + 3, SIDE[1]] });
      expect(steps).toContain(DEATH);
      expect(explodes).toEqual([]);
      expect(nylo.alive).toBe(false);
      expect(removed).toBeDefined();
    });
  });

  it('lets a Nylocas already dying finish its death clip through Verzik’s death', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const world = engine['worldState'];
    // Standing still (bound), so its clip starts the tick after the kill and it leaves two later.
    const dying = nylocas('verzik-nylo-dying', 8382, [43, 22], 0);
    dying.debuffs = { boundUntilTick: 30 };
    world.registerNpc(dying);
    advance(engine, 9);
    queuePlayerHit(engine, dying, 10);
    advance(engine, 10);
    expect(dying.deathAnimationTick).toBe(11);
    engine.setBossHp(0);
    advance(engine, 11);
    expect(world.getNpc(dying.id)).toBe(dying);
    advance(engine, 12);
    expect(world.getNpc(dying.id)).toBe(dying);
    advance(engine, 13);
    expect(world.getNpc(dying.id)).toBeNull();
  });
});

describe('Verzik yellow messages', () => {
  const immune = { type: 'game_message', segments: [{ text: 'Verzik Vitur is currently immune!' }] };
  const covered = {
    type: 'game_message',
    segments: [{ text: 'The power resonating here protects you from the blast.' }],
  };

  it('refuses an attack during the yellow charge with the immunity message', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    prepareNextSpecial(engine, 'yellows');
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, windup + 1);
    expect(engine.getLastTickEvents()).toContainEqual(expect.objectContaining(immune));
  });

  it('drops an attack during the web walk silently', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    engine['worldState'].getNpc(BOSS)!.position = [33, 25];
    prepareNextSpecial(engine, 'webs');
    advance(engine, CAPTURES.opening.first);
    engine.applyAction({ type: 'attackTarget', targetId: BOSS });
    advance(engine, CAPTURES.opening.first + 1);
    expect(engine.getAttackTarget()).toBeNull();
    expect(engine.getLastTickEvents()).not.toContainEqual(expect.objectContaining(immune));
  });

  it('tells a player on the pool at impact that it protects them', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    prepareNextSpecial(engine, 'yellows');
    const windup = CAPTURES.opening.first;
    advance(engine, windup);
    const pool = cue(engine)
      .flatMap(({ graphics }) => graphics)
      .find(({ spotAnimId }) => spotAnimId === 1595)?.target;
    if (pool?.kind !== 'tile') return expect.fail('Expected a pool tile');
    const impact = windup + CAPTURES.specials.yellowImpact;
    advance(engine, impact - 1);
    engine['worldState'].getPlayer()!.position = [...pool.position];
    advance(engine, impact, [...pool.position]);
    expect(engine.getDamageHistory().some(({ source }) => source === 'Verzik power blast')).toBe(false);
    expect(engine.getLastTickEvents()).toContainEqual(expect.objectContaining(covered));

    const exposed = setup({ mechanics: { infiniteHealth: true } });
    prepareNextSpecial(exposed, 'yellows');
    advance(exposed, impact);
    expect(exposed.getLastTickEvents()).not.toContainEqual(expect.objectContaining(covered));
  });
});

describe('Verzik transfer sounds', () => {
  const sounds = (engine: SimulationEngine) =>
    engine.getLastTickEvents().filter(({ type }) => type === VERZIK_IMPACT_AUDIO_EVENT);

  it('places the Athanatos heal and poison sounds on its centre tile', () => {
    const engine = athanatosReady({ through: 12 });
    const purple = engine['worldState'].getNpc('verzik-athanatos')!;
    const centre: Coordinate = [purple.position[0] + 1, purple.position[1] + 1];
    let heal: GameEventLike | undefined;
    for (let tick = 13; tick <= 15 && !heal; tick++) {
      advance(engine, tick);
      heal = sounds(engine).find((event) => (event as GameEventLike).impact === 'athanatosHeal') as GameEventLike;
    }
    expect(heal).toMatchObject({ impact: 'athanatosHeal', position: centre });
    reportAthanatosAttack(engine);
    advance(engine, engine.currentTick + 4);
    expect(sounds(engine)).toContainEqual(expect.objectContaining({ impact: 'poisonTransfer', position: centre }));
  });

  it('places the Matomenos heal sound on its southwest tile', () => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, 42);
    const red = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8385)!;
    advance(engine, 43);
    expect(sounds(engine)).toContainEqual(expect.objectContaining({ impact: 'matomenosHeal', position: red.position }));
  });
});

type GameEventLike = { readonly impact?: unknown; readonly position?: unknown };

describe('Verzik adds committed to their exit and periodic damage', () => {
  const burn = (npc: NpcActor, dueTick: number) => {
    npc.burnStacks = [{ origin: 'special-attack', sourceId: 'player', pulsesRemaining: 1 }];
    npc.burnNextPulseTick = dueTick;
  };

  it('lets a 1-HP exploding Nylocas finish its exit through a burn pulse', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const world = engine['worldState'];
    const nylo = nylocas('verzik-nylo-burning', 8381, [43, 22], -1);
    nylo.debuffs = { boundUntilTick: 30 };
    world.registerNpc(nylo);
    advance(engine, 24);
    nylo.vitals.hp = 1;
    burn(nylo, 26);
    advance(engine, 25);
    expect(nylo.untargetable).toBe(true);
    advance(engine, 27);
    expect(nylo.alive).toBe(true);
    expect(nylo.death).toBeUndefined();
    expect(world.getNpc(nylo.id)).toBe(nylo);
    advance(engine, 28);
    expect(world.getNpc(nylo.id)).toBeNull();
  });

  it('lets a 1-HP transferring Athanatos finish its exit through a burn pulse', () => {
    const start = () => {
      const engine = athanatosReady();
      reportAthanatosAttack(engine);
      return engine;
    };
    // The tick the transfer commits: the first boss attack after the mark.
    const probe = start();
    let committed = 0;
    for (let tick = 16; tick <= 30 && committed === 0; tick++) {
      advance(probe, tick);
      if (probe['worldState'].getNpc('verzik-athanatos')?.untargetable) committed = tick;
    }
    expect(committed).toBeGreaterThan(15);

    const engine = start();
    advance(engine, committed - 1);
    const purple = engine['worldState'].getNpc('verzik-athanatos')!;
    purple.vitals.hp = 1;
    burn(purple, committed + 1);
    advance(engine, committed + 1);
    expect(purple.alive).toBe(true);
    expect(purple.death).toBeUndefined();
    advance(engine, committed + 3);
    expect(engine['worldState'].getNpc('verzik-athanatos')).toBeNull();
    // Not a kill: the purple cooldown stands.
    expect(castsPurpleThrough(engine, committed + 16)).toBe(false);
  });

  it('lets a 1-HP Matomenos finish its absorption through a poison pulse', () => {
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, 42);
    const red = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8385)!;
    red.vitals.hp = 1;
    red.poison = { sourceId: 'player', severity: 6, nextPulseTick: 44 };
    advance(engine, 43);
    expect(red.untargetable).toBe(true);
    advance(engine, 44);
    expect(red.alive).toBe(true);
    expect(red.death).toBeUndefined();
    let removedAt = 0;
    for (let tick = 45; tick <= 52 && removedAt === 0; tick++) {
      advance(engine, tick);
      if (!engine['worldState'].getNpc(red.id)) removedAt = tick;
    }
    expect(removedAt).toBeGreaterThan(44);
    expect(red.alive).toBe(true);
  });
});

describe('Verzik add stats', () => {
  it('spawns the Matomenos with its Normal Mode Verzik levels', () => {
    // https://oldschool.runescape.wiki/w/Nylocas_Matomenos?oldid=15434131, version "Normal Mode Verzik" (8385).
    const engine = setup({ start: 'phase-two-combat', mechanics: { infiniteHealth: true }, roll: () => 0.9 });
    engine.setBossHp(900);
    advance(engine, 42);
    const red = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8385)!;
    expect(red.formulaStats?.levels).toEqual({ attack: 1, strength: 1, defence: 50, ranged: 1, magic: 50 });
    expect(Object.values(red.formulaStats?.defensive ?? {}).every((bonus) => bonus === 0)).toBe(true);
    expect(red.formulaStats?.elementalWeakness).toEqual({ element: 'fire', percent: 15 });
    expect(red.vitals.maxHp).toBe(150);
    // The NPC defence roll: (50 + 9) × (0 + 64).
    expect((red.formulaStats!.levels.defence + 9) * (0 + 64)).toBe(3776);
  });

  it('gives the combat Nylocas their fire weakness and poison immunity, and leaves the webs alone', () => {
    const engine = setup({ mechanics: { infiniteHealth: true } });
    const encounter = engine['encounter'] as VerzikEncounter;
    prepareNextSpecial(engine, 'nylocas');
    encounter['webFlights'] = [{ tile: [23, 20], landTick: 1 }];
    advance(engine, 1);
    const web = engine['worldState'].getNpcs().find(({ npcTypeId }) => npcTypeId === 8376)!;
    advance(engine, CAPTURES.opening.first);
    const nylo = engine['worldState'].getNpcs().find(isVerzikNylocas)!;
    expect(nylo.formulaStats).toMatchObject({
      poisonResistance: 100,
      elementalWeakness: { element: 'fire', percent: 15 },
      levels: { attack: 0, strength: 0, defence: 0, ranged: 0, magic: 0 },
    });
    expect(web.formulaStats?.poisonResistance).toBeUndefined();
    expect(web.formulaStats?.elementalWeakness).toBeUndefined();
  });
});

describe('Verzik Athanatos and venomous magic', () => {
  // A mark shows as the poison transfer on the next boss attack.
  const marked = ({ weapon }: { weapon: number }, info: Partial<EncounterPlayerAttackStartedInfo> = {}) => {
    const engine = athanatosReady({ weapon });
    reportAthanatosAttack(engine, { attackType: 'magic', attackKind: 'magic_shadow', rolledDamage: 10, ...info });
    return verzikHpAfterTransferSlot(engine) === 2625 - 65;
  };

  it.each([
    ['Trident of the swamp', 12899],
    ['Trident of the swamp (e)', 22292],
    ['Toxic staff of the dead', 12904],
  ])('marks Athanatos on an accurate %s cast', (_, weapon) => {
    expect(marked({ weapon })).toBe(true);
    expect(marked({ weapon }, { accurate: false, rolledDamage: 0 })).toBe(false);
  });

  it.each([
    ['Trident of the seas', 11905],
    ['Staff of the dead', 11791],
    ['Uncharged trident of the swamp', 12900],
  ])('leaves Athanatos unmarked by a %s cast', (_, weapon) => {
    expect(marked({ weapon })).toBe(false);
  });

  it('marks Athanatos on an accurate melee hit with the charged Toxic staff of the dead only', () => {
    // https://oldschool.runescape.wiki/w/Toxic_staff_of_the_dead?oldid=15421763
    const melee = { attackType: 'melee', attackKind: 'melee_crush' } as const;
    expect(marked({ weapon: 12904 }, melee)).toBe(true);
    expect(marked({ weapon: 12904 }, { ...melee, accurate: false, rolledDamage: 0 })).toBe(false);
    // The uncharged staff carries no venom.
    expect(marked({ weapon: 12902 }, melee)).toBe(false);
  });

  it('marks Athanatos on a Smoke cast only when its poison roll succeeded', () => {
    const smoke = { spellId: 'Smoke Barrage' } as const;
    expect(marked({ weapon: 11905 }, { ...smoke, carriesPoison: true })).toBe(true);
    expect(marked({ weapon: 11905 }, smoke)).toBe(false);
    // The poison needs a damaging hit, as Smoke's own does.
    expect(marked({ weapon: 11905 }, { ...smoke, carriesPoison: true, rolledDamage: 0 })).toBe(false);
  });
});

describe('Verzik game messages', () => {
  const messages = (engine: SimulationEngine, text: string) =>
    engine.getLastTickEvents().filter((event) => event.type === 'game_message' && JSON.stringify(event).includes(text))
      .length;

  it('says when Aranea boots block a web snap', () => {
    // https://oldschool.runescape.wiki/w/Aranea_boots?oldid=15192520
    const text = 'Your Aranea boots let you avoid the spider-based attack.';
    const first: Coordinate = [23, 20];
    const second: Coordinate = [24, 20];
    const third: Coordinate = [25, 20];
    const engine = setup({ tile: first, roll: () => 0 });
    engine.setEquipment({ boots: 29806 });
    const encounter = engine['encounter'] as VerzikEncounter;
    engine['worldState'].getNpc(BOSS)!.combat.nextActionTick = 100;
    encounter['webFlights'] = [
      { tile: first, landTick: 1 },
      { tile: second, landTick: 5 },
      { tile: third, landTick: 9 },
    ];
    const said: [tick: number, count: number][] = [];
    const binds: number[] = [];
    const stuck: number[] = [];
    const walk = (tick: number) => (tick < 14 ? undefined : tick < 19 ? second : third);
    for (let tick = 1; tick <= 23; tick++) {
      const boundBefore = encounter['players'].of('player').boundWeb;
      advance(engine, tick, walk(tick));
      const count = messages(engine, text);
      if (count > 0) said.push([tick, count]);
      if (
        encounter['players'].of('player').boundWeb !== null &&
        encounter['players'].of('player').boundWeb !== boundBefore
      )
        binds.push(tick);
      for (const event of engine.getLastTickEvents()) {
        if (isCoreEvent(event, 'overhead_text') && event.overheadText === 'I was stuck in a web!') stuck.push(tick);
      }
    }
    // The boots stop the snaps, not the binds: the tracker speaks once for each bind.
    expect(binds.length).toBeGreaterThan(1);
    expect(stuck).toEqual(binds);
    const snaps = engine.getDamageHistory().filter(({ source }) => source === 'Verzik webs');
    // The first and third webs' snaps are blocked, eight ticks apart; the second one's lands.
    expect(snaps.map(({ tick }) => tick)).toEqual([19]);
    // One message per blocked snap.
    expect(said).toEqual([
      [15, 1],
      [23, 1],
    ]);
  });

  describe('defence reduction', () => {
    // https://oldschool.runescape.wiki/w/Theatre_of_Blood/Strategies?oldid=15434605
    const text = 'Verzik Vitur absorbs the defence reduction!';
    const run = (start: string, target: string, weapon: number, special: boolean, roll: number) => {
      const engine = setup({ start, mechanics: { infiniteHealth: true }, roll: () => roll });
      engine.setEquipment({ weapon });
      advance(engine, 2);
      if (special) engine.applyAction({ type: 'specialAttackToggle' });
      engine.applyAction({ type: 'attackTarget', targetId: target });
      let said = 0;
      let landed = 0;
      for (let tick = 3; tick <= 16; tick++) {
        advance(engine, tick);
        said += messages(engine, text);
        landed += engine
          .getLastTickEvents()
          .filter(
            (event) => isCoreEvent(event, 'hitsplat_spawned') && event.targetId === target && event.amount > 0,
          ).length;
      }
      return { said, landed, boss: engine['worldState'].getNpc(target)! };
    };

    it.each([
      ['Phase 2', 'phase-two-combat', VERZIK_ACTOR_ID],
      ['Phase 3', 'phase-three', BOSS],
    ])('is said once when a %s Dragon warhammer special lands', (_, start, target) => {
      const { said, landed, boss } = run(start, target, 13576, true, 0.05);
      expect(landed).toBeGreaterThan(0);
      expect(boss.debuffs?.defenceDrain ?? 0).toBe(0);
      expect(said).toBe(1);
    });

    it('is not said for a special that drains nothing', () => {
      const { said, landed } = run('phase-three', BOSS, 5698, true, 0.05);
      expect(landed).toBeGreaterThan(0);
      expect(said).toBe(0);
    });
  });
});

describe('Verzik practice switches', () => {
  /** Flips one switch on a live run, as Practice does, keeping its other mechanics. */
  const flip = (engine: SimulationEngine, key: string, on: boolean) =>
    engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), [key]: on });
  const projectileIds = (engine: SimulationEngine) =>
    cue(engine).flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
  const nylocasOut = (engine: SimulationEngine) => engine['worldState'].getNpcs().filter(isVerzikNylocas);

  describe('P3 Specials', () => {
    const [FIRST, BASIC, ENRAGED] = [CAPTURES.opening.first, 7, 5];
    const GREEN = 1598;
    const phaseThree = (options: Parameters<typeof setup>[0] = {}) =>
      setup({ ...options, mechanics: { infiniteHealth: true, ...options.mechanics } });
    const bossOf = (engine: SimulationEngine) => engine['worldState'].getNpc(BOSS)!;

    /** Her turns through `last`: `basic`, or the special taken, a Nylocas summon included. */
    const turns = (engine: SimulationEngine, last: number, eachTick?: () => void) => {
      const taken: [number, string][] = [];
      while (engine.currentTick < last) {
        const nylocasBefore = new Set(nylocasOut(engine).map(({ id }) => id));
        advance(engine, engine.currentTick + 1);
        eachTick?.();
        const clip = cue(engine)
          .flatMap(({ animations }) => animations)
          .find(({ actorId }) => actorId === BOSS)?.clipId;
        if (!clip) continue;
        const summoned = nylocasOut(engine).some(({ id }) => !nylocasBefore.has(id));
        const special = clip === 'web' || clip === 'yellow' ? clip : projectileIds(engine).includes(GREEN) && 'green';
        taken.push([engine.currentTick, summoned ? 'nylocas' : special || 'basic']);
      }
      return taken;
    };
    const basicsFrom = (first: number, count: number, interval: number) =>
      Array.from({ length: count }, (_, index): [number, string] => [first + index * interval, 'basic']);
    const expectFree = (engine: SimulationEngine) => {
      expect(bossOf(engine).combat.targetId).toBe('player');
      expect(bossOf(engine).attackBlockedUntilTick ?? 0).toBeLessThanOrEqual(engine.currentTick);
    };

    it.each([
      { name: 'before enrage', start: 'phase-three', first: FIRST, interval: BASIC },
      { name: 'during enrage', start: 'enrage', first: ENRAGED, interval: ENRAGED },
    ])('makes every turn a basic over a full rotation $name', ({ start, first, interval }) => {
      const engine = phaseThree({ start, mechanics: { [VERZIK_P3_SPECIALS_KEY]: false } });
      // Four basics and a special's slot, four times over, then on into the next rotation.
      const last = first + 25 * interval;
      let tornado = false;
      const taken = turns(engine, last, () => {
        expectFree(engine);
        tornado ||= engine['worldState'].getNpc(VERZIK_TORNADO_ID) !== null;
      });
      expect(taken).toEqual(basicsFrom(first, 26, interval));
      expect(tornado).toBe(start === 'enrage');
    });

    it('still enrages, with its tornado and its speed', () => {
      const engine = phaseThree({ mechanics: { [VERZIK_P3_SPECIALS_KEY]: false } });
      advance(engine, FIRST + 1);
      engine.setBossHp(525);
      advance(engine, FIRST + 2);
      expect(engine['worldState'].getNpc(VERZIK_TORNADO_ID)).not.toBeNull();
      expect(turns(engine, FIRST + 2 + 12 * ENRAGED)).toEqual(basicsFrom(FIRST + 2 + ENRAGED, 12, ENRAGED));
    });

    it('keeps chasing on the turns that would open the web walk and the yellow charge', () => {
      for (const special of ['webs', 'yellows'] as const) {
        const engine = phaseThree({ tile: [24, 18], mechanics: { [VERZIK_P3_SPECIALS_KEY]: false } });
        advance(engine, FIRST - 1);
        const boss = bossOf(engine);
        boss.position = [32, 18];
        prepareNextSpecial(engine, special);
        advance(engine, FIRST);
        expect(boss.position, special).toEqual([31, 18]);
        expectFree(engine);
      }
    });

    describe.each([
      { when: 'on the walk', flipAfter: (walk: number, _spin: number) => walk },
      { when: 'on arrival', flipAfter: (_walk: number, spin: number) => spin - 1 },
      { when: 'during the spin', flipAfter: (_walk: number, spin: number) => spin + 5 },
    ])('switched off $when to the webs', ({ flipAfter }) => {
      it('finishes the spin and its recovery, then makes basics', () => {
        const probe = phaseThree();
        const spin = beginWebSpin(probe, [33, 25]);
        const engine = phaseThree();
        bossOf(engine).position = [33, 25];
        prepareNextSpecial(engine, 'webs');
        const flippedAt = flipAfter(FIRST, spin);
        advance(engine, flippedAt);
        flip(engine, VERZIK_P3_SPECIALS_KEY, false);
        let volleys = 0;
        const taken = turns(engine, spin + CAPTURES.specials.webHold + 12 * BASIC, () => {
          volleys += projectileIds(engine).includes(1601) ? 1 : 0;
          if (engine.currentTick >= spin + 30) expectFree(engine);
        });
        expect(taken).toEqual([
          ...(flippedAt < spin ? [[spin, 'web']] : []),
          ...basicsFrom(spin + CAPTURES.specials.webHold, 13, BASIC),
        ]);
        expect(volleys).toBeGreaterThan(20);
      });
    });

    it('lands a yellow charge already under way and recovers from it, then makes basics', () => {
      const engine = phaseThree();
      prepareNextSpecial(engine, 'yellows');
      advance(engine, FIRST + 3);
      flip(engine, VERZIK_P3_SPECIALS_KEY, false);
      const taken = turns(engine, FIRST + CAPTURES.specials.yellowHold + 9 * BASIC, () => {
        if (engine.currentTick >= FIRST + CAPTURES.specials.yellowImpact) expectFree(engine);
      });
      expect(taken).toEqual(basicsFrom(FIRST + CAPTURES.specials.yellowHold, 10, BASIC));
      expect(
        engine
          .getDamageHistory()
          .filter(({ source }) => source === 'Verzik power blast')
          .map(({ tick }) => tick),
      ).toEqual([FIRST + CAPTURES.specials.yellowImpact]);
    });

    it('lands a green ball already in the air', () => {
      const engine = phaseThree();
      prepareNextSpecial(engine, 'green');
      advance(engine, FIRST);
      expect(projectileIds(engine)).toContain(GREEN);
      flip(engine, VERZIK_P3_SPECIALS_KEY, false);
      advance(engine, FIRST + CAPTURES.specials.greenImpact);
      expect(engine.getDamageHistory()).toContainEqual(
        expect.objectContaining({ tick: FIRST + CAPTURES.specials.greenImpact, baseDamage: 74 }),
      );
    });

    it('leaves a Nylocas already out to run its course', () => {
      const engine = phaseThree();
      prepareNextSpecial(engine, 'nylocas');
      advance(engine, FIRST);
      expect(nylocasOut(engine)).toHaveLength(1);
      flip(engine, VERZIK_P3_SPECIALS_KEY, false);
      let exploded = false;
      turns(engine, FIRST + 40, () => {
        exploded ||= nylocasOut(engine).some((nylo) => (nylo.state.explodesAt ?? Infinity) <= engine.currentTick);
      });
      expect(exploded).toBe(true);
      expect(nylocasOut(engine)).toEqual([]);
    });

    it.each([
      // Slots 5, 10, 15 and 20 are the specials' own: each one replaced moves the rotation on by one.
      { replaced: 0, next: 'nylocas' },
      { replaced: 1, next: 'web' },
      { replaced: 2, next: 'yellow' },
      { replaced: 3, next: 'green' },
      { replaced: 4, next: 'nylocas' },
    ])('takes up the $next after four basics when switched back on with $replaced replaced', ({ replaced, next }) => {
      const engine = phaseThree({ mechanics: { [VERZIK_P3_SPECIALS_KEY]: false } });
      const lastReplaced = FIRST + (5 * replaced - 1) * BASIC;
      const from = replaced === 0 ? 1 : lastReplaced;
      const before = turns(engine, from);
      expect(before.every(([, turn]) => turn === 'basic')).toBe(true);
      flip(engine, VERZIK_P3_SPECIALS_KEY, true);
      const due = lastReplaced + 5 * BASIC;
      // The web walk takes as long as she is far from the anchor.
      const taken = turns(engine, due + 15);
      expect(taken.slice(0, 5).map(([, turn]) => turn)).toEqual(['basic', 'basic', 'basic', 'basic', next]);
      if (next === 'web') expect(taken[4][0]).toBeGreaterThanOrEqual(due);
      else expect(taken[4][0]).toBe(due);
    });

    it.each(['start', 'jump'] as const)('opens a Webs %s with its webs, then makes basics', (origin) => {
      const off = { [VERZIK_P3_SPECIALS_KEY]: false };
      const engine = phaseThree({
        start: origin === 'start' ? 'webs' : 'phase-three',
        tile: [32, 20],
        mechanics: off,
      });
      if (origin === 'jump') {
        advance(engine, 10);
        engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'webs' });
      }
      const spin = origin === 'start' ? 6 : 17;
      const recovered = spin + CAPTURES.specials.webHold;
      const taken = turns(engine, recovered + 21 * BASIC, () => {
        if (engine.currentTick >= spin + 30) expectFree(engine);
      });
      expect(taken).toEqual([[spin, 'web'], ...basicsFrom(recovered, 22, BASIC)]);
    });
  });

  describe('Purple Nylocas', () => {
    const PURPLE = 1586;
    const [URN, LIGHTNING] = [1583, 1585];
    const FIRST = 3;
    const phaseTwo = (roll: () => number, on: boolean) =>
      setup({
        start: 'phase-two-combat',
        tile: [35, 26],
        mechanics: { infiniteHealth: true, [VERZIK_PURPLE_NYLOCAS_KEY]: on },
        roll,
      });
    /** Her projectiles on each tick through `last` that launched any. */
    const casts = (engine: SimulationEngine, last: number) => {
      const seen: [number, number[]][] = [];
      while (engine.currentTick < last) {
        advance(engine, engine.currentTick + 1);
        const ids = projectileIds(engine);
        if (ids.length > 0) seen.push([engine.currentTick, ids]);
      }
      return seen;
    };

    it('never casts one, nor its small Nylocas, through a long Phase 2, and keeps the urns and lightning', () => {
      // A zero roll takes the purple on every turn that can cast it.
      const engine = phaseTwo(() => 0, false);
      const seen = casts(engine, FIRST + 4 * 59);
      expect(seen).toEqual(
        Array.from({ length: 60 }, (_, turn) => [FIRST + 4 * turn, [turn % 5 === 4 ? LIGHTNING : URN]]),
      );
      expect(engine['worldState'].getNpcs().map(({ id }) => id)).toEqual([VERZIK_ACTOR_ID]);
    });

    it('still summons the Matomenos and casts blood below the threshold', () => {
      const engine = phaseTwo(() => 0, false);
      advance(engine, FIRST);
      engine.setBossHp(900);
      const seen = casts(engine, FIRST + 60).flatMap(([, ids]) => ids);
      expect(engine['worldState'].getNpcs().some(({ npcTypeId }) => npcTypeId === 8385)).toBe(true);
      expect(seen).toContain(1591);
      expect(seen).not.toContain(PURPLE);
    });

    it('comes back through its ordinary draw, not a forced cast', () => {
      let roll = 0;
      const engine = phaseTwo(() => roll, false);
      advance(engine, FIRST + 4 * 30);
      flip(engine, VERZIK_PURPLE_NYLOCAS_KEY, true);
      roll = 0.9;
      expect(casts(engine, FIRST + 4 * 33).flatMap(([, ids]) => ids)).not.toContain(PURPLE);
      roll = 0.1;
      expect(casts(engine, FIRST + 4 * 34)).toEqual([[FIRST + 4 * 34, [PURPLE]]]);
    });

    it('lands one already cast, which heals her, and keeps the cooldown it started', () => {
      const engine = phaseTwo(() => 0, true);
      advance(engine, FIRST);
      expect(projectileIds(engine)).toContain(PURPLE);
      flip(engine, VERZIK_PURPLE_NYLOCAS_KEY, false);
      engine.setBossHp(1500);
      advance(engine, FIRST + 12);
      const world = engine['worldState'];
      expect(world.getNpc('verzik-athanatos')?.alive).toBe(true);
      expect(world.getNpc(VERZIK_ACTOR_ID)!.vitals.hp).toBeGreaterThan(1500);
      // As after its poison transfer: gone, with the twenty attacks after the cast still to pass.
      world.removeActor('verzik-athanatos');
      flip(engine, VERZIK_PURPLE_NYLOCAS_KEY, true);
      const purples = casts(engine, FIRST + 4 * 25).filter(([, ids]) => ids.includes(PURPLE));
      expect(purples.map(([tick]) => tick)).toEqual([FIRST + 4 * 21]);
    });

    it('lets one alive pass on its poison and leave, with none after it', () => {
      const engine = athanatosReady();
      flip(engine, VERZIK_PURPLE_NYLOCAS_KEY, false);
      reportAthanatosAttack(engine);
      expect(verzikHpAfterTransferSlot(engine)).toBe(2625 - 65);
      advance(engine, 23);
      expect(engine['worldState'].getNpc('verzik-athanatos')).toBeNull();
      expect(castsPurpleThrough(engine, 160)).toBe(false);
    });

    it('leaves the Phase 3 Nylocas alone', () => {
      const engine = setup({ mechanics: { infiniteHealth: true, [VERZIK_PURPLE_NYLOCAS_KEY]: false } });
      advance(engine, CAPTURES.opening.firstNylo);
      expect(nylocasOut(engine)).toHaveLength(1);
    });
  });
});
