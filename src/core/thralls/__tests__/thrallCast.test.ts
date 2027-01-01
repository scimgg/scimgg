import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioEngine } from '../../../audio/AudioEngine';
import { coreAudioRules } from '../../../audio/coreAudioRules';
import { EventAudioPlayer } from '../../../audio/EventAudioPlayer';
import { selectInfoboxes } from '../../../components/InfoBox/selectInfoboxes';
import { getSpellRuneRequirement, RUNE, SPELL_LEVEL_REQUIREMENTS } from '../../../data/spellRunes';
import { lobbySnapshot } from '../../../test/helpers/encounterSnapshot';
import type { Coordinate, MechanicsConfig } from '../../../types/simulation';
import type { NpcActor } from '../../actors/NpcActor';
import type { ArenaConfig } from '../../arena/ArenaConfig';
import { getArenaConfig, isWalkableTile, setArenaConfig } from '../../constants';
import type { EncounterOutcome } from '../../encounters/outcome';
import type { Encounter, EncounterEngineRules } from '../../encounters/types';
import { type GameEvent, isCoreEvent } from '../../events/types';
import { SimulationEngine } from '../../SimulationEngine';
import type { WorldState } from '../../WorldState';
import { BOOK_OF_THE_DEAD_ITEM_ID, THRALL_KIND_VISUALS, THRALL_VARIANTS } from '../thrallData';

/**
 * Casting a Resurrect spell through the engine's real action path.
 */

const PLAYER_POS: Coordinate = [10, 10];
const GREATER_GHOST = 'Resurrect Greater Ghost';
const GREATER_RUNES = [RUNE.fire, RUNE.blood, RUNE.cosmic];

/** An arena of open tiles around the player, minus the blocked ones. */
function arenaWithout(blocked: readonly (readonly [number, number])[]): ArenaConfig {
  const walkable = new Set<string>();
  for (let x = 0; x < 21; x++) {
    for (let y = 0; y < 21; y++) walkable.add(`${x},${y}`);
  }
  for (const [x, y] of blocked) walkable.delete(`${x},${y}`);
  return { bounds: null, walkableTiles: walkable, collisionMap: null };
}

class CastTestEncounter implements Encounter {
  readonly kind = 'thrall-cast-test';
  /** A tick whose inputs an action lock drops, as wave 69's intro locks them from `onTickStart`. */
  lockTick: number | null = null;
  constructor(
    private readonly arena: ArenaConfig,
    private readonly npcs: readonly NpcActor[],
  ) {}
  getDefaultPlayerStart(): Coordinate {
    return PLAYER_POS;
  }
  getIntroConfig(): null {
    return null;
  }
  createNpcs(): NpcActor[] {
    return [...this.npcs];
  }
  reset(): void {}
  getSeeds(): Record<string, unknown> {
    return {};
  }
  resolveHazards() {
    return [];
  }
  processPostTick() {
    return [];
  }
  getOutcome(): EncounterOutcome {
    return { phase: 'active' };
  }
  getSnapshot() {
    return lobbySnapshot();
  }
  getDefaultMechanicsConfig(): Partial<MechanicsConfig> {
    return {};
  }
  getArenaConfig(): ArenaConfig {
    return this.arena;
  }
  getNpcDamageSourceLabel(): string {
    return 'ThrallCastTest';
  }
  getEngineRules(): EncounterEngineRules {
    return {
      onTickStart: (ctx) => {
        if (ctx.tick === this.lockTick) ctx.lockPlayerActionsUntil(ctx.tick + 1);
        return null;
      },
    };
  }
}

function dummy(position: Coordinate): NpcActor {
  return {
    id: 'dummy',
    kind: 'npc',
    role: 'npc',
    alive: true,
    position,
    previousPosition: position,
    facing: 0,
    size: 1,
    vitals: { hp: 1_000_000, maxHp: 1_000_000 },
    npcTypeId: 1,
    archetypeId: 'test-dummy',
    history: new Map(),
    combat: {
      attackSpeed: 4,
      attackRange: 1,
      attackStyle: 'melee',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

interface Options {
  readonly blocked?: readonly (readonly [number, number])[];
  readonly mca?: boolean;
  readonly book?: 'inventory' | 'equipment' | 'none';
  readonly spellbook?: 'arceuus' | 'standard';
  readonly runes?: readonly number[];
  readonly magic?: number;
  readonly prayer?: number;
  /** Carried after the runes and the book. */
  readonly extraItems?: readonly number[];
  readonly combatSeed?: number;
}

function fixture(options: Options = {}) {
  const encounter = new CastTestEncounter(arenaWithout(options.blocked ?? []), [dummy([10, 14])]);
  const engine = new SimulationEngine({
    encounter,
    startPos: PLAYER_POS,
    ...(options.combatSeed === undefined ? {} : { combatSeed: options.combatSeed }),
  });
  engine.setMechanicsConfig({ masterCombatAchievements: options.mca ?? false });
  const world = Reflect.get(engine, 'worldState') as WorldState;
  const player = world.getPlayer()!;
  const book = options.book ?? 'inventory';
  engine.setInventory([
    ...(options.runes ?? GREATER_RUNES).map((id) => ({ id })),
    ...(book === 'inventory' ? [{ id: BOOK_OF_THE_DEAD_ITEM_ID }] : []),
    ...(options.extraItems ?? []).map((id) => ({ id })),
  ]);
  if (book === 'equipment') engine.setEquipment({ shield: BOOK_OF_THE_DEAD_ITEM_ID });
  engine.setCombatSupplies({ ...player.combatSupplies, spellbook: options.spellbook ?? 'arceuus' });
  player.stats.magic = { current: options.magic ?? 99, max: 99 };
  const prayer = options.prayer ?? 50;
  player.prayerState = { ...player.prayerState, points: prayer };
  player.stats.prayer.current = prayer;
  const events: GameEvent[] = [];
  const step = (): void => {
    engine.advanceTick(world.getPlayer()!.position);
    events.push(...engine.getLastTickEvents());
  };
  const runTo = (tick: number): void => {
    while (engine.currentTick < tick) step();
  };
  const thralls = () => world.getOwnedNpcs('player');
  const cast = (spellName = GREATER_GHOST): void => engine.applyAction({ type: 'castThrall', spellName });
  const castCount = (): number => events.filter((event) => isCoreEvent(event, 'spell_self_cast')).length;
  return { engine, encounter, world, player, events, step, runTo, thralls, cast, castCount };
}

let previousArena = getArenaConfig();
let previousUnboundedFallback = false;
beforeEach(() => {
  previousArena = getArenaConfig();
  previousUnboundedFallback = previousArena.walkableTiles === null && isWalkableTile(0, 0);
});
afterEach(() => {
  setArenaConfig(previousArena, previousUnboundedFallback);
});

describe('casting a thrall', () => {
  it('spends the prayer points and spawns the greater ghost next to the player', () => {
    const f = fixture();
    f.cast();
    f.step();

    expect(f.player.prayerState.points).toBe(44);
    expect(f.player.stats.prayer.current).toBe(44);
    const [thrall] = f.thralls();
    expect(thrall).toMatchObject({ npcTypeId: 10880, ownerId: 'player' });
    expect(Math.max(Math.abs(thrall.position[0] - 10), Math.abs(thrall.position[1] - 10))).toBe(1);
    const cast = f.events.find((event) => isCoreEvent(event, 'spell_self_cast'));
    expect(cast).toMatchObject({ animationId: 8973, spotAnimId: 1873 });
  });

  it('plays the cast cues: spawn spotanim 1903 and sounds 5063 + 5054', () => {
    const f = fixture();
    f.cast();
    f.step();
    const [thrall] = f.thralls();
    expect(f.events.filter((event) => isCoreEvent(event, 'npc_graphic_applied'))).toEqual([
      expect.objectContaining({ targetId: thrall.id, spotAnimId: 1903 }),
    ]);
    const audio = { play: vi.fn() };
    new EventAudioPlayer(audio as unknown as AudioEngine, coreAudioRules).onEvents(f.events, [...f.player.position]);
    expect(audio.play.mock.calls.map(([id]) => id)).toEqual([5063, 5054]);
  });

  it.each(
    THRALL_VARIANTS.filter((variant) => variant.tier === 'greater'),
  )('plays the spawn graphic on the new $kind thrall', ({ spellName, kind }) => {
    const f = fixture();
    f.cast(spellName);
    f.step();
    const [thrall] = f.thralls();
    expect(f.events.filter((event) => isCoreEvent(event, 'npc_graphic_applied'))).toEqual([
      expect.objectContaining({
        targetId: thrall.id,
        spotAnimId: THRALL_KIND_VISUALS[kind].spawnSpotAnimId,
        height: 0,
      }),
    ]);
  });

  // The captures' 61 casts rose on every one of the player's 8 neighbors.
  describe('the spawn tile', () => {
    const SEEDS = Array.from({ length: 80 }, (_, index) => index + 1);
    const spawnTile = (options: Options): Coordinate => {
      const f = fixture(options);
      f.cast();
      f.step();
      const [thrall] = f.thralls();
      expect(thrall.facing, 'it rises facing south').toBe(0);
      return [...thrall.position] as Coordinate;
    };
    const key = ([x, y]: Coordinate): string => `${x},${y}`;

    it('is any of the 8 neighbors across seeds', () => {
      const seen = new Set(SEEDS.map((combatSeed) => key(spawnTile({ combatSeed }))));
      const neighbors = [-1, 0, 1].flatMap((dx) =>
        [-1, 0, 1].flatMap((dy) => (dx === 0 && dy === 0 ? [] : [key([10 + dx, 10 + dy])])),
      );
      expect([...seen].sort()).toEqual(neighbors.sort());
    });

    // With the south and west tiles blocked, the thrall's own step rules also refuse the diagonals past them.
    it('is never a blocked neighbor or one past a blocked corner', () => {
      const blocked: [number, number][] = [
        [10, 9],
        [9, 10],
      ];
      const seen = new Set(SEEDS.map((combatSeed) => key(spawnTile({ combatSeed, blocked }))));
      expect([...seen].sort()).toEqual(['10,11', '11,10', '11,11']);
    });

    it("is the player's own tile when no neighbor is free", () => {
      const blocked: [number, number][] = [
        [10, 9],
        [9, 10],
        [10, 11],
        [11, 10],
      ];
      expect(spawnTile({ blocked })).toEqual([10, 10]);
    });

    // `yama_forfeit_breath.txt`: never targeted, it sets off 7 times before its first attack, within 3 tiles of its spawn tile.
    it('wanders near it with no target', () => {
      const f = fixture({ combatSeed: 1, magic: 99, mca: true });
      f.cast();
      f.step();
      const [thrall] = f.thralls();
      const spawn = [...thrall.position] as Coordinate;
      const tiles = new Set<string>();
      for (let tick = 0; tick < 150; tick++) {
        f.step();
        expect(
          Math.max(Math.abs(thrall.position[0] - spawn[0]), Math.abs(thrall.position[1] - spawn[1])),
        ).toBeLessThanOrEqual(2);
        tiles.add(key(thrall.position));
      }
      expect(thrall.combat.targetId).toBeNull();
      expect(tiles.size, 'it moved').toBeGreaterThan(1);
    });
  });

  it.each([
    ['99 Magic', 99, false, 99],
    ['99 Magic with the Master rewards', 99, true, 198],
    ['104 boosted Magic', 104, false, 104],
    ['104 boosted Magic with the Master rewards', 104, true, 208],
  ])('lasts the current Magic level in ticks at %s', (_name, magic, mca, duration) => {
    const f = fixture({ magic, mca });
    f.runTo(5);
    f.cast();
    f.step();
    const castTick = f.engine.currentTick;
    const state = f.thralls()[0] as NpcActor & { state: { expiresTick: number } };
    expect(state.state.expiresTick).toBe(castTick + duration);

    // Its infobox counts the same time, down to the thrall's last tick.
    const timer = () => selectInfoboxes(f.engine.getState()).find(({ id }) => id === 'thrall')?.ticksRemaining;
    expect(timer()).toBe(duration);
    f.runTo(castTick + duration - 1);
    expect(timer()).toBe(1);
    f.step();
    expect(f.thralls()).toHaveLength(0);
    expect(timer()).toBeUndefined();
  });

  it('defaults the Master Combat Achievements toggle off', async () => {
    const { mergeMechanicsConfig, GLOBAL_PLAYER_TOGGLES } = await import('../../../types/simulation');
    expect(mergeMechanicsConfig().masterCombatAchievements).toBe(false);
    expect(GLOBAL_PLAYER_TOGGLES).toContainEqual(
      expect.objectContaining({
        key: 'masterCombatAchievements',
        label: 'Master Combat Achievements',
        info: 'Thralls last twice as long.',
      }),
    );
  });

  it('accepts the Book of the Dead equipped as well as carried', () => {
    const f = fixture({ book: 'equipment' });
    f.cast();
    f.step();
    expect(f.thralls()).toHaveLength(1);
  });

  it('recasts after the cooldown: the old thrall goes the same tick with its grave message', () => {
    const f = fixture();
    f.cast();
    f.step();
    const first = f.thralls()[0];
    f.runTo(f.engine.currentTick + 16);
    f.events.length = 0;
    f.cast();
    f.step();

    expect(f.world.getNpc(first.id)).toBeNull();
    expect(f.thralls()).toHaveLength(1);
    expect(f.thralls()[0].id).not.toBe(first.id);
    expect(f.events.some((event) => isCoreEvent(event, 'actor_despawned') && event.actorId === first.id)).toBe(true);
    const message = f.events.find((event) => isCoreEvent(event, 'game_message'));
    expect(message).toMatchObject({ segments: [{ text: 'Your greater ghostly thrall returns to the grave.' }] });
    expect(f.player.prayerState.points).toBe(38);
  });

  // The boundary is counted between the ticks the casts EXECUTE on, not the clicks: the cooldown is
  // set in the input band and the timer band counts it down later in the same tick.
  it('shares one 16-tick cooldown across all nine spells: refused 15 ticks after a cast, accepted at 16', () => {
    const f = fixture();
    f.cast();
    f.step();
    const castTick = f.engine.currentTick;
    expect(f.thralls()).toHaveLength(1);

    f.runTo(castTick + 14);
    f.cast('Resurrect Greater Zombie');
    f.step();
    expect(f.engine.currentTick).toBe(castTick + 15);
    expect(f.thralls()).toEqual([expect.objectContaining({ npcTypeId: 10880 })]);
    expect(f.player.prayerState.points).toBe(44);

    f.cast('Resurrect Greater Zombie');
    f.step();
    expect(f.engine.currentTick).toBe(castTick + 16);
    expect(f.thralls()).toEqual([expect.objectContaining({ npcTypeId: 10886 })]);
    expect(f.player.prayerState.points).toBe(38);
  });

  describe('a failed cast changes nothing', () => {
    function expectRefused(f: ReturnType<typeof fixture>, setup: () => void, spell = GREATER_GHOST): void {
      f.cast();
      f.step();
      setup();
      const before = { prayer: f.player.prayerState.points, thrall: f.thralls()[0]?.id };
      f.events.length = 0;
      f.cast(spell);
      f.step();
      expect(f.player.prayerState.points).toBe(before.prayer);
      expect(f.thralls().map((t) => t.id)).toEqual(before.thrall === undefined ? [] : [before.thrall]);
      expect(f.events.some((event) => isCoreEvent(event, 'spell_self_cast'))).toBe(false);
    }

    const messages = (f: ReturnType<typeof fixture>) =>
      f.events.flatMap((event) => (isCoreEvent(event, 'game_message') ? event.segments.map(({ text }) => text) : []));

    it('during the cooldown, with the game message', () => {
      const f = fixture();
      expectRefused(f, () => f.runTo(f.engine.currentTick + 10));
      expect(messages(f)).toEqual(['You can only cast resurrection spells every 10 seconds.']);
    });

    it.each<[string, (f: ReturnType<typeof fixture>) => void]>([
      ['the book of the dead', (f) => f.engine.setInventory(GREATER_RUNES.map((id) => ({ id })))],
      [
        'prayer',
        (f) => {
          f.player.prayerState = { ...f.player.prayerState, points: 5 };
          f.player.stats.prayer.current = 5;
        },
      ],
      ['its runes', (f) => f.engine.setInventory([{ id: BOOK_OF_THE_DEAD_ITEM_ID }])],
      ['the Arceuus book', (f) => f.engine.setCombatSupplies({ ...f.player.combatSupplies, spellbook: 'standard' })],
    ])('during the cooldown, without the cooldown message, when it lacks %s too', (_name, lose) => {
      const f = fixture();
      expectRefused(f, () => lose(f));
      expect(messages(f)).toEqual([]);
    });

    it('without the Book of the Dead', () => {
      const f = fixture({ book: 'none' });
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
      expect(f.player.combatTimers.resurrectCooldownTicks).toBe(0);
    });

    it('with 5 prayer for a greater thrall (cost 6)', () => {
      const f = fixture({ prayer: 5 });
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(5);
      expect(f.player.combatTimers.resurrectCooldownTicks).toBe(0);
    });

    it('on another spellbook', () => {
      const f = fixture({ spellbook: 'standard' });
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
    });

    it('at Magic 75 for a greater thrall', () => {
      const f = fixture({ magic: 75 });
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
    });

    it('without the runes', () => {
      const f = fixture({ runes: [] });
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
    });

    it('leaves the old thrall standing when a recast is refused for the Book of the Dead', () => {
      const f = fixture();
      expectRefused(f, () => {
        f.engine.setInventory([...GREATER_RUNES.map((id) => ({ id }))]);
        f.player.combatTimers = { ...f.player.combatTimers, resurrectCooldownTicks: 0 };
      });
    });

    it('leaves the old thrall standing when a recast is refused for prayer', () => {
      const f = fixture();
      expectRefused(f, () => {
        f.player.prayerState = { ...f.player.prayerState, points: 5 };
        f.player.stats.prayer.current = 5;
        f.player.combatTimers = { ...f.player.combatTimers, resurrectCooldownTicks: 0 };
      });
    });

    it('ignores a name that is not a Resurrect spell', () => {
      const f = fixture();
      f.cast('Death Charge');
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
    });
  });

  it('does not reset the attack timer or the target', () => {
    const attackState = (f: ReturnType<typeof fixture>) => ({
      attackTarget: f.player.attackTarget,
      cooldownTracks: f.player.cooldownTracks,
      autoAttackPause: f.player.autoAttackPause,
      nextAttackTick: f.engine.getPlayerNextAttackTick(f.player.id),
    });
    const [withCast, without] = [fixture(), fixture()];
    for (const f of [withCast, without]) {
      f.engine.setAttackTarget('dummy');
      f.runTo(f.engine.currentTick + 3);
    }
    withCast.cast();
    withCast.step();
    without.step();
    expect(withCast.thralls()).toHaveLength(1);
    expect(attackState(withCast)).toEqual(attackState(without));
    expect(withCast.player.attackTarget).toBe('dummy');
  });

  describe('runs at its place in the tick input queue', () => {
    const SUPER_RESTORE_4 = 3024;
    /** Slot after the three runes and the book. */
    const RESTORE_SLOT = 4;
    const drink = (f: ReturnType<typeof fixture>): void =>
      f.engine.applyAction({ type: 'itemAction', inventoryIndex: RESTORE_SLOT, option: 'default' });

    it('does nothing at click time', () => {
      const f = fixture();
      f.cast();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
      expect(f.player.combatTimers.resurrectCooldownTicks).toBe(0);
    });

    it('pays with the points a restore dose drunk earlier in the same tick put in', () => {
      const restoreOnly = fixture({ prayer: 5, extraItems: [SUPER_RESTORE_4] });
      drink(restoreOnly);
      restoreOnly.step();
      const restored = restoreOnly.player.prayerState.points;
      expect(restored).toBeGreaterThan(5);

      const f = fixture({ prayer: 5, extraItems: [SUPER_RESTORE_4] });
      drink(f);
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(1);
      expect(f.player.prayerState.points).toBe(restored - 6);
    });

    it('is refused, charging nothing, when the restore dose comes after it', () => {
      const restoreOnly = fixture({ prayer: 5, extraItems: [SUPER_RESTORE_4] });
      drink(restoreOnly);
      restoreOnly.step();

      const f = fixture({ prayer: 5, extraItems: [SUPER_RESTORE_4] });
      f.cast();
      drink(f);
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(restoreOnly.player.prayerState.points);
      expect(f.player.combatTimers.resurrectCooldownTicks).toBe(0);
      expect(f.castCount()).toBe(0);
    });

    it('pays once for two casts in one tick: the second meets the first one cooldown', () => {
      const f = fixture();
      f.cast();
      f.cast('Resurrect Greater Zombie');
      f.step();
      expect(f.thralls()).toEqual([expect.objectContaining({ npcTypeId: 10880 })]);
      expect(f.player.prayerState.points).toBe(44);
      expect(f.castCount()).toBe(1);
    });

    it('is dropped with the rest of the queue on an action-locked tick', () => {
      const f = fixture();
      f.encounter.lockTick = f.engine.currentTick + 1;
      f.cast();
      f.step();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.player.prayerState.points).toBe(50);
      expect(f.player.combatTimers.resurrectCooldownTicks).toBe(0);
      expect(f.castCount()).toBe(0);
    });

    it('does not carry into the next run when a reset comes before its tick', () => {
      const f = fixture();
      f.cast();
      f.engine.reset();
      f.events.length = 0;
      f.step();
      f.step();
      expect(f.thralls()).toHaveLength(0);
      expect(f.castCount()).toBe(0);

      // The new run could cast it, so nothing but the reset stopped the stale one.
      f.cast();
      f.step();
      expect(f.thralls()).toHaveLength(1);
    });
  });

  // /w/Thrall: Magic 38 / 57 / 76 and 2 / 4 / 6 prayer points for the lesser / superior / greater tier.
  it.each(THRALL_VARIANTS)('casts $spellName at Magic $magicLevel for $prayerCost prayer, spawning NPC $npcTypeId', ({
    spellName,
    magicLevel,
    prayerCost,
    npcTypeId,
  }) => {
    expect(SPELL_LEVEL_REQUIREMENTS[spellName]).toBe(magicLevel);
    const runes = getSpellRuneRequirement(spellName) ?? [];
    const short = fixture({ runes, magic: magicLevel - 1 });
    short.cast(spellName);
    short.step();
    expect(short.thralls()).toEqual([]);
    expect(short.player.prayerState.points).toBe(50);

    const f = fixture({ runes, magic: magicLevel });
    f.cast(spellName);
    f.step();
    expect(f.player.prayerState.points).toBe(50 - prayerCost);
    expect(f.thralls()).toEqual([expect.objectContaining({ npcTypeId, ownerId: 'player' })]);
  });
});
