import { describe, expect, it } from 'vitest';
import { getArenaConfig } from '../../../core/constants';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import type { GameEvent } from '../../../core/events/types';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import {
  OLM_FIRE_WALL_ACTOR_PREFIX,
  OLM_FIRE_WALL_NPC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_KNOCKBACK_SEQ,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_SPOTANIMS,
} from '../../../npcs/olm/constants';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import {
  canSpawnOlmFlameWallAt,
  OLM_FIRE_DOUSED_EVENT,
  OLM_PHASE_ANIM_EVENT,
  type OlmElementState,
  type OlmHeadDirection,
  type OlmSide,
} from '../constants';
import type { GreatOlmEncounter } from '../GreatOlmEncounter';
import { FLAME_WALL_LEAP_LINE, FLAME_WALL_LEAPS } from './fixtures/olmSpecialsCapture';
import {
  carryItems,
  castsTargetedCrystals,
  chatLinesOf,
  createOlmHazardEngine,
  graphicsOf,
  headAttackedThisTick,
  headLaunchesOf,
  isAmbientFallingCrystal,
  isBlankHeadAttack,
  isCrystalBombLob,
  LANCE_GEAR,
  olmState,
  projectilesOf,
  restoreArenaGlobalsAfterEach,
  WATER_STRIKE_RUNES,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const hasGameMessage = (engine: SimulationEngine, needle: string): boolean =>
  chatLinesOf(engine.getLastTickEvents()).some((m) => m.text.includes(needle));
/** Puts a Deep Burn in flight at the user, to land on `tick`. */
const sendDeepBurn = (encounter: GreatOlmEncounter, tick: number): void => {
  encounter['playerState']('player').deepBurnLandTick = tick;
};
const flameWallsOf = (engine: SimulationEngine) => olmState(engine).flameWalls ?? [];
const fireCount = (engine: SimulationEngine): number =>
  engine.getState().npcs.filter((n) => n.id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX)).length;
/** Whether the installed arena lets the player onto the tile (a standing wall's tiles block). */
const isWalkable = (x: number, y: number): boolean => getArenaConfig().walkableTiles?.has(`${x},${y}`) === true;

describe('Great Olm Flame phase', () => {
  it('resolves Flame Wall + Fire 7558 Douse via npcInteraction', () => {
    // Flame Wall spawns Fire NPCs (7558) at cast + 4; Douse routes through npcInteraction (not Attack).
    const flameEngine = createOlmHazardEngine({}, [32, 44], 32);
    carryItems(flameEngine, WATER_STRIKE_RUNES);
    flameEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    for (let i = 0; i < 4; i++) flameEngine.advanceTick([32, 44]);
    const fireNpcs = flameEngine.getState().npcs.filter((n) => n.id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX));
    expect(fireNpcs.length).toBe(20);

    const adjacentFire = fireNpcs.find((n) => n.position[0] === 32 && n.position[1] === 45);
    if (!adjacentFire) throw new Error('No Fire on [32, 45]');
    expect(flameEngine.acceptsEncounterInput({ kind: 'npcInteraction', targetId: adjacentFire.id })).toBe(true);
    expect(flameEngine.acceptsEncounterInput({ kind: 'npcInteraction', targetId: OLM_HEAD_ACTOR_ID })).toBe(false);

    // Attacking a Fire NPC must neither damage nor extinguish it.
    flameEngine.setAttackTarget(adjacentFire.id);
    flameEngine.advanceTick([32, 44]);
    expect(flameEngine.getState().npcs.some((n) => n.id === adjacentFire.id)).toBe(true);

    // RSProx `sub-3285`: the spam line and splash sound 1876 on the douse tick, the tile open a tick
    // later and the Fire gone the tick after. The Fire has no graphic of its own: what shows is the
    // douse spell's, here Water Strike's (`sub-3282`; olmFlamePhaseCapture.test.ts).
    flameEngine.applyAction({ type: 'npcInteraction', targetId: adjacentFire.id });
    flameEngine.advanceTick([32, 44]);
    const douseEvents = flameEngine.getLastTickEvents();
    expect(douseEvents.filter((ev) => ev.type === 'game_message')).toMatchObject([
      { kind: 'spam', segments: [{ text: 'You douse the flame.' }] },
    ]);
    expect(douseEvents.filter((ev) => ev.type === OLM_FIRE_DOUSED_EVENT)).toMatchObject([
      { position: [32, 45], method: 'Water Strike' },
    ]);
    expect(douseEvents.filter(isEncounterVisualEvent).flatMap((ev) => ev.graphics.map((g) => g.spotAnimId))).toEqual([
      93, 95,
    ]);
    expect(flameEngine.getState().npcs.some((n) => n.id === adjacentFire.id)).toBe(true);
    // A second Douse on the same Fire does nothing.
    expect(flameEngine.acceptsEncounterInput({ kind: 'npcInteraction', targetId: adjacentFire.id })).toBe(false);

    // Douse + 1: the tile is open (the player steps onto it), the Fire still stands.
    flameEngine.advanceTick([32, 45]);
    expect(flameEngine.getState().playerPosition).toEqual([32, 45]);
    expect(flameEngine.getState().npcs.some((n) => n.id === adjacentFire.id)).toBe(true);

    // Douse + 2: the Fire goes.
    flameEngine.advanceTick([32, 46]);
    expect(flameEngine.getState().npcs.some((n) => n.id === adjacentFire.id)).toBe(false);
    expect(flameEngine.getState().playerPosition).toEqual([32, 46]);
  });

  it('opens a Fire tile when its Fire is dead without a douse', () => {
    const engine = createOlmHazardEngine({}, [32, 44], 32);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    for (let i = 0; i < 4; i++) engine.advanceTick([32, 44]);
    const fire = engine
      .getState()
      .npcs.find((n) => n.id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX) && n.position[0] === 32 && n.position[1] === 45);
    if (!fire) throw new Error('No Fire on [32, 45]');
    const world = Reflect.get(engine, 'worldState') as WorldState;
    const fireActor = world.getNpc(fire.id);
    if (!fireActor) throw new Error('No Fire actor');
    fireActor.vitals.hp = 0;
    fireActor.alive = false;
    // The NPC band sees the Fire dead and opens its tile before the player's step.
    engine.advanceTick([32, 45]);
    expect(engine.getState().playerPosition).toEqual([32, 45]);
    engine.advanceTick([32, 46]);
    expect(engine.getState().playerPosition).toEqual([32, 46]);
  });

  it('burns six times from the landing, draining Prayer too, with the hit a tick after each pulse', () => {
    // RSProx `sub-843`: flight 46 + 10 per tile, the infection line on landing, six pulses 8 apart
    // (graphic 1351 at height 110, -2 to the five combat stats and Prayer), the 5 the tick after.
    const mechanics = { olmAttacks: true, olmSpecials: true, olmElement: 'flame' } as const;
    const engine = createOlmHazardEngine(mechanics, [35, 44], 84);
    let castTick = -1;
    let endDelayCycles = -1;
    let dist = -1;
    for (let t = 1; t <= 300 && castTick < 0; t++) {
      engine.advanceTick([35, 44]);
      const burn = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.burnProjectile)[0];
      if (!burn) continue;
      castTick = engine.getState().currentTick;
      endDelayCycles = burn.endDelayCycles;
      dist = Math.max(
        Math.abs(Math.floor(burn.sourcePosition[0]) - 35),
        Math.abs(Math.floor(burn.sourcePosition[1]) - 44),
      );
      expect(chatLinesOf(engine.getLastTickEvents())).toEqual([]);
    }
    expect(castTick).toBeGreaterThan(0);
    expect(endDelayCycles).toBe(46 + 10 * dist);
    // Hold the head still so only the burn touches the player from here.
    engine.setMechanicsConfig({
      infiniteHealth: true,
      infiniteStamina: true,
      olmSide: 'east',
      olmStartPhase: '1',
      ...mechanics,
      olmAttacks: false,
      olmSpecials: false,
    });

    const impactTick = castTick + Math.floor((endDelayCycles - 1) / 30);
    const pulses: number[] = [];
    const hits: number[] = [];
    const lines: [number, string][] = [];
    const says: number[] = [];
    for (let t = castTick + 1; t <= impactTick + 50; t++) {
      const before = engine.getState();
      engine.advanceTick([35, 44]);
      const after = engine.getState();
      const events = engine.getLastTickEvents();
      for (const line of chatLinesOf(events)) lines.push([t, line.text]);
      for (const say of events.filter((event) => event.type === 'overhead_text')) {
        expect(say).toMatchObject({
          anchor: { kind: 'actor', actorId: 'player' },
          overheadText: 'Burn with me!',
          durationCycles: 150,
        });
        says.push(t);
      }
      for (const hit of after.damageHistory.filter((h) => h.tick === t && h.source === 'OlmDeepBurn')) {
        expect(hit.baseDamage).toBe(5);
        hits.push(t);
      }
      const spots = graphicsOf(events, OLM_SPOTANIMS.burnSpot);
      if (spots.length === 0) {
        expect(after.stats.attack.current).toBeGreaterThanOrEqual(before.stats.attack.current);
        expect(after.stats.prayer.current).toBe(before.stats.prayer.current);
        continue;
      }
      pulses.push(t);
      expect(spots).toEqual([
        expect.objectContaining({ height: 110, target: { kind: 'attached', actorId: 'player' } }),
      ]);
      // The drains land on the pulse itself (passive regen may return 1 to a combat stat on a 100-tick beat).
      for (const skill of ['attack', 'strength', 'defence', 'ranged', 'magic'] as const) {
        expect(before.stats[skill].current - after.stats[skill].current, `${skill} @${t}`).toBeGreaterThanOrEqual(1);
        expect(before.stats[skill].current - after.stats[skill].current, `${skill} @${t}`).toBeLessThanOrEqual(2);
      }
      expect(after.stats.prayer.current).toBe(before.stats.prayer.current - 2);
      expect(after.prayerState.points).toBe(before.prayerState.points - 2);
    }
    const expectedPulses = [0, 8, 16, 24, 32, 40].map((d) => impactTick + d);
    expect(pulses).toEqual(expectedPulses);
    expect(hits).toEqual(expectedPulses.map((t) => t + 1));
    // On every pulse the player says "Burn with me!" over their head and in public chat, after the
    // tick's game lines; nothing once the burn is over.
    expect(says).toEqual(expectedPulses);
    expect(lines).toEqual([
      [impactTick, 'The Great Olm infects you with a burning overwhelming power.'],
      ...expectedPulses.slice(0, -1).map((t): [number, string] => [t, 'Burn with me!']),
      [impactTick + 40, 'You feel the deep burning inside dissipate.'],
      [impactTick + 40, 'Burn with me!'],
    ]);
  });

  it('opens a Flame phase with "The Great Olm rises with the power of flame.", flame in red', () => {
    // RSProx `sub-820`, `sub-843`, `sub-3282`: `<col=ff0000>flame</col>`.
    const engine = createOlmHazardEngine({ olmElement: 'flame' }, [33, 44], 5);
    engine.advanceTick([33, 44]);
    expect(chatLinesOf(engine.getLastTickEvents())).toEqual([
      { text: 'The Great Olm rises with the power of ' },
      { text: 'flame', color: '#ff0000' },
      { text: '.' },
    ]);
    engine.advanceTick([33, 44]);
    expect(chatLinesOf(engine.getLastTickEvents())).toEqual([]);
  });

  it('switches prayers off when a Deep Burn pulse empties Prayer, and not under Infinite Prayer', () => {
    for (const infinitePrayer of [false, true]) {
      const mechanics = { olmAttacks: true, olmSpecials: true, olmElement: 'flame', infinitePrayer } as const;
      const engine = createOlmHazardEngine(mechanics, [35, 44], 84);
      let landed = -1;
      for (let t = 1; t <= 300 && landed < 0; t++) {
        engine.advanceTick([35, 44]);
        if (hasGameMessage(engine, 'The Great Olm infects you')) landed = engine.getState().currentTick;
      }
      expect(landed).toBeGreaterThan(0);
      engine.setMechanicsConfig({
        infiniteHealth: true,
        infiniteStamina: true,
        olmSide: 'east',
        olmStartPhase: '1',
        ...mechanics,
        olmAttacks: false,
        olmSpecials: false,
      });
      engine.queueProtectionPrayer(PrayerType.ProtectMagic);
      for (let t = landed + 1; t < landed + 8; t++) engine.advanceTick([35, 44]);
      expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
      engine.prayerState.points = 2;
      engine.advanceTick([35, 44]); // the second pulse
      expect(graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.burnSpot)).toHaveLength(1);
      if (infinitePrayer) {
        expect(engine.getState().activePrayer).toBe(PrayerType.ProtectMagic);
        expect(engine.getState().prayerState.points).toBeGreaterThan(0);
      } else {
        expect(engine.getState().prayerState.points).toBe(0);
        expect(engine.getState().activePrayer).toBeNull();
        expect(engine.getLastTickEvents().some((ev) => ev.type === 'prayer_depleted')).toBe(true);
      }
    }
  });

  it('burns nothing on the tick the player dies, the pulse included', () => {
    const engine = createOlmHazardEngine({ infiniteHealth: false, olmSpecials: false }, [35, 44], 84);
    const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
    const world = Reflect.get(engine, 'worldState') as WorldState;
    engine.advanceTick([35, 44]);
    const deathTick = engine.getState().currentTick + 1;
    // A Deep Burn lands, its first pulse due, on the tick a lethal hit lands earlier in the band.
    sendDeepBurn(encounter, deathTick);
    const pending = Reflect.get(encounter, 'pendingHazardDamage') as { tick: number; damage: number; source: string }[];
    pending.push({ tick: deathTick, damage: 99, source: 'OlmPortal' });
    const drained = () => {
      const stats = world.getPlayer()!.stats;
      return [stats.attack, stats.strength, stats.defence, stats.ranged, stats.magic].map((stat) => stat.current);
    };
    const statsBefore = drained();
    engine.advanceTick([35, 44]);
    expect(engine.getState().failedCondition).toBe('Death');
    expect(graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.burnSpot)).toEqual([]);
    expect(chatLinesOf(engine.getLastTickEvents()).some((line) => line.text.includes('urn'))).toBe(false);
    expect(engine.getLastTickEvents().filter((event) => event.type === 'overhead_text')).toEqual([]);
    expect(drained()).toEqual(statsBefore);
    expect(olmState(engine).burnTicksRemaining ?? 0).toBe(0);
  });

  it('blocks N/S Flame Wall rows at T+2 while keeping E/W corridor open, spawns 7558 at T+4, and expires after 7t at T+11', () => {
    // Escaping on T+1 (before T+2 LOC 26209 spawns) crosses y=43 cleanly.
    const escapeEngine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], 91);
    escapeEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    escapeEngine.advanceTick([33, 42]);
    expect(escapeEngine.getState().playerPosition[1]).toBeLessThan(43);

    // Waiting inside corridorY=44 blocks N/S movement at T+2 (before 7558 spawns) while keeping E/W open.
    const trappedEngine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], 92);
    trappedEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });

    trappedEngine.advanceTick([33, 44]);
    expect(flameWallsOf(trappedEngine)).toEqual([{ corridorY: 44 }]);
    expect(isWalkable(33, 45)).toBe(true);

    // T+2: invisible wall blocks [33, 45] / [33, 46] even though 7558 NPCs have not spawned yet.
    trappedEngine.advanceTick([33, 46]);
    expect(isWalkable(33, 45)).toBe(false);
    expect(isWalkable(33, 43)).toBe(false);
    expect(fireCount(trappedEngine)).toBe(0);
    expect(trappedEngine.getState().playerPosition).toEqual([33, 44]);

    // T+3: E/W corridor movement inside y=44 still works while N/S is blocked.
    trappedEngine.advanceTick([31, 44]);
    expect(trappedEngine.getState().playerPosition).toEqual([31, 44]);
    expect(fireCount(trappedEngine)).toBe(0);

    // T+4: NPC 7558 fire walls spawn, one on each of the 20 wall tiles, for 7 ticks.
    trappedEngine.advanceTick([31, 44]);
    expect(fireCount(trappedEngine)).toBe(20);
    expect(isWalkable(33, 45)).toBe(false);

    // T+5..T+10: still standing, no expiry hit yet.
    for (let t = 5; t <= 10; t++) {
      trappedEngine.advanceTick([31, 44]);
      expect(flameWallsOf(trappedEngine)).toHaveLength(1);
      expect(fireCount(trappedEngine)).toBe(20);
    }
    expect(trappedEngine.getState().damageHistory.some((h) => h.source === 'OlmFlameWall')).toBe(false);

    // T+11: expires after 7 active ticks / 9 blocked ticks, dealing 41-65 typeless damage if trapped.
    trappedEngine.advanceTick([31, 44]);
    expect(flameWallsOf(trappedEngine)).toHaveLength(0);
    expect(fireCount(trappedEngine)).toBe(0);
    const scorchHit = trappedEngine.getState().damageHistory.find((h) => h.source === 'OlmFlameWall');
    expect(scorchHit).toBeDefined();
    expect(scorchHit?.attackType).toBe('typeless');
    expect(scorchHit?.baseDamage).toBeGreaterThanOrEqual(41);
    expect(scorchHit?.baseDamage).toBeLessThanOrEqual(65);
    // A plain game line, with no color (RSProx `sub-820`).
    expect(chatLinesOf(trappedEngine.getLastTickEvents())).toEqual([
      { text: 'You are scorched by the imbued flames.' },
    ]);

    // T+12: N/S walkability is restored once the flame wall expires.
    trappedEngine.advanceTick([31, 42]);
    expect(trappedEngine.getState().playerPosition).toEqual([31, 42]);
  });

  it('leaps players off T+2 spawning Flame Wall rows 1 tile outside (or inside if outside is unwalkable) and discards walk target', () => {
    // Interior wall row: corridorY=44 -> rows 43 & 45 -> player on [33, 45] leaps outside to [33, 46].
    const outerEngine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], 93);
    outerEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    expect(chatLinesOf(outerEngine.getLastTickEvents())).toEqual([]);
    outerEngine.advanceTick([33, 45]);
    expect(outerEngine.getState().playerPosition).toEqual([33, 45]);

    outerEngine.advanceTick([33, 45]);
    expect(outerEngine.getState().playerPosition).toEqual([33, 46]);
    expect(outerEngine.didLastTickDiscardWalkTarget()).toBe(true);
    // A forced move with the knockback seq 1114 (RSProx `sub-820`).
    expect(outerEngine.getLastTickEvents().filter((ev) => ev.type === 'player_forced_move')).toMatchObject([
      { from: [33, 45], to: [33, 46], sequenceId: OLM_KNOCKBACK_SEQ },
    ]);
    expect(OLM_KNOCKBACK_SEQ).toBe(1114);
    const leapHit = outerEngine.getState().damageHistory.find((h) => h.source === 'OlmFlameWall');
    expect(leapHit?.attackType).toBe('typeless');
    expect(leapHit?.baseDamage).toBeGreaterThanOrEqual(5);
    expect(leapHit?.baseDamage).toBeLessThanOrEqual(10);
    expect(chatLinesOf(outerEngine.getLastTickEvents())).toEqual([
      { text: 'You leap away from the flame, getting slightly scorched in the process.' },
    ]);

    // NE crystal rock [37, 52] unwalkable: corridorY=50, player on [37, 51] falls back inside to [37, 50].
    const neRockEngine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [37, 50], 94);
    neRockEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    neRockEngine.advanceTick([37, 51]);
    expect(neRockEngine.getState().playerPosition).toEqual([37, 51]);
    neRockEngine.advanceTick([37, 51]);
    expect(neRockEngine.getState().playerPosition).toEqual([37, 50]);
    expect(neRockEngine.didLastTickDiscardWalkTarget()).toBe(true);
  });

  it.each(
    FLAME_WALL_LEAPS,
  )('scorches a player on the wall as it blocks and leaps them only if they stay on it ($source)', (rec) => {
    // Cast from the corridor on tick 0; the player is on the recorded tile by the end of tick 1 and
    // on tick 2, as the wall blocks, walks to the recorded end tile (standing still for a leap).
    const corridor: Coordinate = [rec.startTile[0], (rec.wallRows[0] + rec.wallRows[1]) / 2];
    const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, corridor, 93);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([...rec.startTile]);
    expect(engine.getState().playerPosition).toEqual(rec.startTile);
    engine.advanceTick([...rec.endTile]);
    const events = engine.getLastTickEvents();
    expect(engine.getState().damageHistory.filter((h) => h.source === 'OlmFlameWall')).toHaveLength(1);
    expect(chatLinesOf(events)).toEqual([{ text: FLAME_WALL_LEAP_LINE }]);
    const forcedMoves = events.filter((ev) => ev.type === 'player_forced_move');
    if (rec.leapTile === null) {
      expect(engine.getState().playerPosition).toEqual(rec.endTile);
      expect(forcedMoves).toEqual([]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(false);
    } else {
      expect(engine.getState().playerPosition).toEqual(rec.leapTile);
      expect(forcedMoves).toMatchObject([{ from: rec.endTile, to: rec.leapTile, sequenceId: OLM_KNOCKBACK_SEQ }]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
    }
  });

  it('never leaps the player onto another wall that still blocks, as two debug walls can overlap', () => {
    // Wall A around row 49 (rows 48 and 50); a tick later wall B around row 50 (rows 49 and 51).
    const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [37, 49], 93);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([37, 50]);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    // A blocks: the player on its row 50 leaps outward onto B's row 51, not yet blocking.
    engine.advanceTick([37, 50]);
    expect(engine.getState().playerPosition).toEqual([37, 51]);
    // B blocks: outward is the NE rock and the corridor tile [37, 50] is A's, still blocking, so the
    // leap takes the nearest open floor tile.
    engine.advanceTick([37, 51]);
    expect(engine.getState().playerPosition).toEqual([36, 52]);
    expect(isWalkable(36, 52)).toBe(true);
    expect(engine.getLastTickEvents().filter((ev) => ev.type === 'player_forced_move')).toHaveLength(1);
  });

  it('does not leap a player off a wall row outside the wall itself, such as in an alcove', () => {
    // The wall covers x = 28..37 only (RSProx: 20 blocking LOCs and 20 Fires a cast); with Olm East the
    // West Shadow alcove [27, 40] is open floor on the wall's row.
    const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [28, 41], 93);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    engine.advanceTick([27, 40]);
    expect(engine.getState().playerPosition).toEqual([27, 40]);
    engine.advanceTick([27, 40]);
    expect(isWalkable(28, 40)).toBe(false);
    expect(engine.getState().playerPosition).toEqual([27, 40]);
    expect(engine.getState().damageHistory.some((h) => h.source === 'OlmFlameWall')).toBe(false);
    expect(engine.getLastTickEvents().some((ev) => ev.type === 'player_forced_move')).toBe(false);
  });

  it('runs a Flame Wall and a Deep Burn on through a P1 head fall to their normal end', () => {
    // Live kills: walls standing at a P1/P2 head fall went at cast + 11, and burns kept pulsing after it.
    const engine = createOlmHazardEngine({ olmMageHandDead: true, olmElement: 'flame' }, [37, 40], 86);
    const world = Reflect.get(engine, 'worldState') as WorldState;
    engine.advanceTick([37, 40]);
    // No debug command casts a Deep Burn: land one next tick, as a cast in flight would.
    const landTick = engine.getState().currentTick + 1;
    sendDeepBurn(Reflect.get(engine, 'encounter') as GreatOlmEncounter, landTick);
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
    const castTick = engine.getState().currentTick;
    world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);

    let fallTick = -1;
    const pulses: number[] = [];
    const lines: [number, string][] = [];
    for (let t = castTick + 1; t <= landTick + 41; t++) {
      engine.advanceTick([37, 40]);
      const events = engine.getLastTickEvents();
      if (events.some((ev) => ev.type === OLM_PHASE_ANIM_EVENT && (ev as { kind?: string }).kind === 'fall')) {
        fallTick = t;
      }
      if (graphicsOf(events, OLM_SPOTANIMS.burnSpot).length > 0) pulses.push(t);
      for (const line of chatLinesOf(events)) lines.push([t, line.text]);
      // The walls (rows 39 and 41) block from cast + 2 and their Fires stand from cast + 4, to cast + 11.
      if (t >= castTick + 2) expect(isWalkable(37, 41), `@${t}`).toBe(t >= castTick + 11);
      if (t >= castTick + 4) expect(fireCount(engine), `@${t}`).toBe(t < castTick + 11 ? 20 : 0);
    }
    expect(fallTick).toBeGreaterThan(castTick + 2);
    expect(fallTick).toBeLessThan(castTick + 11);
    const scorch = engine.getState().damageHistory.filter((h) => h.source === 'OlmFlameWall');
    expect(scorch.map((h) => h.tick)).toEqual([castTick + 11]);
    expect(pulses).toEqual([0, 8, 16, 24, 32, 40].map((d) => landTick + d));
    expect(pulses.filter((t) => t > fallTick).length).toBeGreaterThanOrEqual(4);
    expect(lines.filter(([, text]) => text.includes('burning'))).toEqual([
      [landTick, 'The Great Olm infects you with a burning overwhelming power.'],
      [landTick + 40, 'You feel the deep burning inside dissipate.'],
    ]);
  });

  it('drops a Deep Burn still in flight at a P1 head fall', () => {
    // Policy, as for Acid Spray's spits in flight (no recording has a burn in flight at a fall).
    const engine = createOlmHazardEngine({ olmMageHandDead: true, olmElement: 'flame' }, [37, 40], 86);
    const world = Reflect.get(engine, 'worldState') as WorldState;
    world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    for (let i = 0; i < 200 && olmState(engine).transitionTicks === 0; i++) engine.advanceTick([37, 40]);
    expect(olmState(engine).transitionTicks).toBeGreaterThan(0);
    sendDeepBurn(Reflect.get(engine, 'encounter') as GreatOlmEncounter, engine.getState().currentTick + 20);
    const lines: string[] = [];
    for (let i = 0; i < 40; i++) {
      engine.advanceTick([37, 40]);
      expect(graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.burnSpot)).toEqual([]);
      expect(engine.getLastTickEvents().filter((event) => event.type === 'overhead_text')).toEqual([]);
      for (const line of chatLinesOf(engine.getLastTickEvents())) lines.push(line.text);
    }
    expect(lines.some((text) => /burning|Burn with me/.test(text))).toBe(false);
  });

  it('gives P2 another element than P1 under Random, and keeps a fixed Flame into P2', () => {
    const elementsAcrossTheFall = (
      olmElement: string,
      seed: number,
    ): [OlmElementState | undefined, OlmElementState | undefined] => {
      const engine = createOlmHazardEngine({ olmMageHandDead: true, olmElement }, [37, 40], seed);
      const first = olmState(engine).element;
      const world = Reflect.get(engine, 'worldState') as WorldState;
      world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
      engine.setEquipment(LANCE_GEAR);
      engine.setSelectedAttackStyleIndex(0);
      engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
      for (let i = 0; i < 200 && olmState(engine).phase === 1; i++) engine.advanceTick([37, 40]);
      expect(olmState(engine).phase, `seed ${seed}`).toBe(2);
      return [first, olmState(engine).element];
    };
    const firsts = new Set<OlmElementState | undefined>();
    for (let seed = 1; seed <= 8; seed++) {
      const [p1, p2] = elementsAcrossTheFall('random', seed);
      firsts.add(p1);
      expect(p2, `seed ${seed}`).not.toBe(p1);
      expect(['acid', 'flame', 'crystal']).toContain(p2);
    }
    expect(firsts).toEqual(new Set(['acid', 'flame', 'crystal']));
    expect(elementsAcrossTheFall('flame', 3)).toEqual(['flame', 'flame']);
  });

  it('prevents Flame Wall from spawning on Flame Skip edge rows (y <= 35 and y >= 51) without falling back to an auto or catch-up', () => {
    // Row 35 and the entrance row 34 (y <= 35) and the north rows (y >= 51, West 4:1 Flame Skip
    // [29, 51]) leave no room for both walls.
    for (const [pos, side] of [
      [[32, 34], 'east'],
      [[35, 35], 'east'],
      [[29, 51], 'west'],
      [[32, 52], 'west'],
    ] as const) {
      const skipCmdEngine = createOlmHazardEngine(
        { olmAttacks: false, olmSpecials: false, olmSide: side },
        [...pos],
        98,
      );
      const handled = skipCmdEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      expect(handled).toBe(true);
      expect(flameWallsOf(skipCmdEngine)).toHaveLength(0);
      expect(skipCmdEngine.getLastTickEvents()).toHaveLength(0);
    }

    // Boundary corridorY rows (36 and 50) spawn both 10-tile fire walls (y=35,37 and y=49,51): every
    // recorded cast was centered on rows 36..50, a player on [28, 36] and one on [36, 36] included.
    for (const [pos, expectedCorridorY] of [
      [[36, 36], 36],
      [[28, 36], 36],
      [[37, 37], 37],
      [[28, 50], 50],
    ] as const) {
      const edgeValidEngine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [...pos], 99);
      edgeValidEngine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      expect(flameWallsOf(edgeValidEngine)).toEqual([{ corridorY: expectedCorridorY }]);
      for (let t = 1; t <= 4; t++) {
        edgeValidEngine.advanceTick([...pos]);
      }
      expect(edgeValidEngine.getState().npcs.filter((n) => n.id.startsWith('olm-fire-'))).toHaveLength(20);
    }

    // Live empowered Head-phase rolls while standing on East [35, 35] and West [29, 51] Flame Skip
    // tiles (Claws defeated so Portals/Crystal Burst cannot move the player off the edge row)
    // produce blank failed Flame Wall ticks with no walls/projectiles/messages and no catch-up.
    for (const [pos, side, seed] of [
      [[35, 35], 'east', 101],
      [[29, 51], 'west', 102],
    ] as const) {
      const liveSkipEngine = createOlmHazardEngine(
        { olmAttacks: true, olmSpecials: true, olmStartPhase: 'head', olmSide: side },
        [...pos],
        seed,
      );
      let blankFailedSlots = 0;
      let nextSlotChecks = 0;
      let nextSlotTick = -1;

      for (let t = 1; t <= 240; t++) {
        liveSkipEngine.advanceTick([...pos]);
        const snap = olmState(liveSkipEngine);
        expect(snap.flameWalls ?? []).toHaveLength(0);
        const events = liveSkipEngine.getLastTickEvents();

        if (t === nextSlotTick) {
          // No catch-up on the NULL or SPECIAL slot after a blank attack: no head seq, no projectile.
          expect(snap.head.seqStartTick).not.toBe(t);
          expect(headLaunchesOf(events)).toEqual([]);
          expect(castsTargetedCrystals(events)).toBe(false);
          nextSlotChecks++;
        }
        if (isBlankHeadAttack(liveSkipEngine, events)) {
          blankFailedSlots++;
          // AUTO_1 (t % 16 === 4) is followed by NULL; AUTO_2 (t % 16 === 12) by SPECIAL (no claws in the Head Phase).
          if (t >= 12 && (t % 16 === 4 || t % 16 === 12)) nextSlotTick = t + 4;
        }
      }

      expect(blankFailedSlots).toBeGreaterThanOrEqual(1);
      expect(nextSlotChecks).toBeGreaterThan(0);
    }
  });

  it('tells a silent Crystal Bomb from the ambient crystals falling with it, so it is no failed Flame Wall', () => {
    // Head Phase waves fall on every head attack's tick, sharing the bomb lob's spotanim `1357`.
    const engine = createOlmHazardEngine({ olmAttacks: true, olmSpecials: true, olmStartPhase: 'head' }, [33, 44], 7);
    for (let t = 1; t <= 600; t++) {
      engine.advanceTick([33, 44]);
      const events = engine.getLastTickEvents();
      const sent = projectilesOf(events, OLM_SPOTANIMS.crystalBombProjectile);
      if (!sent.some(isCrystalBombLob)) continue;
      expect(headAttackedThisTick(engine)).toBe(true);
      expect(chatLinesOf(events)).toEqual([]);
      expect(sent.filter(isAmbientFallingCrystal).length).toBeGreaterThan(0);
      // Two lobs in the empowered Head Phase, and nothing else the head launched.
      expect(headLaunchesOf(events)).toEqual(sent.filter(isCrystalBombLob));
      expect(headLaunchesOf(events)).toHaveLength(2);
      expect(isBlankHeadAttack(engine, events)).toBe(false);
      return;
    }
    throw new Error('No Crystal Bomb in 600 ticks');
  });

  it('starts no cooldown with a failed Flame Wall, so another special can follow inside the shared 3 head attacks', () => {
    // Live kills: the blank attack with a player on row 51 was followed by a Deep Burn 16 ticks later.
    // On [35, 35] every Flame Wall fails. Life Siphon is left out: the shared cooldown does not hold it.
    const elementalSpots = new Set<number>([
      OLM_SPOTANIMS.burnProjectile,
      OLM_SPOTANIMS.acidSpit,
      OLM_SPOTANIMS.fireWallTravel1,
    ]);
    const castsElemental = (events: readonly GameEvent[]) =>
      castsTargetedCrystals(events) ||
      headLaunchesOf(events).some((p) => elementalSpots.has(p.spotAnimId) || isCrystalBombLob(p));
    const engine = createOlmHazardEngine({ olmAttacks: true, olmSpecials: true, olmStartPhase: 'head' }, [35, 35], 101);
    const attacks: { tick: number; blank: boolean; elemental: boolean }[] = [];
    for (let t = 1; t <= 600; t++) {
      engine.advanceTick([35, 35]);
      if (!headAttackedThisTick(engine)) continue;
      const events = engine.getLastTickEvents();
      const blank = isBlankHeadAttack(engine, events);
      attacks.push({ tick: t, blank, elemental: castsElemental(events) });
    }
    const followUps = attacks.flatMap((attack, i) => {
      if (!attack.blank) return [];
      const next = attacks.slice(i + 1).find((later) => later.blank || later.elemental);
      return next ? [next.tick - attack.tick] : [];
    });
    expect(followUps.length).toBeGreaterThan(0);
    // Under 20 ticks is 2 head attacks later at the usual 8-tick spacing.
    expect(Math.min(...followUps)).toBeLessThan(20);
  });

  it('nulls mid-room Flame Walls on head-FOV boundary rows (y=44 facing side; y=39/49 facing MIDDLE)', () => {
    // Exhaustive boundary check on canSpawnOlmFlameWallAt:
    // - South (East RIGHT / West LEFT, FOV 34..44): valid 36..43; y=35 and y=44 fail.
    // - North (East LEFT / West RIGHT, FOV 44..52): valid 45..50; y=44 and y=51 fail.
    // - MIDDLE (FOV 39..49): valid 40..48; y=39 and y=49 fail.
    const validRanges: readonly [OlmSide, OlmHeadDirection, number, number][] = [
      ['east', 'RIGHT', 36, 43],
      ['west', 'LEFT', 36, 43],
      ['east', 'LEFT', 45, 50],
      ['west', 'RIGHT', 45, 50],
      ['east', 'MIDDLE', 40, 48],
      ['west', 'MIDDLE', 40, 48],
    ];
    for (const [side, dir, minY, maxY] of validRanges) {
      for (let y = 34; y <= 52; y++) {
        expect(canSpawnOlmFlameWallAt([32, y], dir, side), `${side} ${dir} y=${y}`).toBe(y >= minY && y <= maxY);
      }
    }

    // Live simulation reproducing RSProx sub-843@1594 (West LEFT on [30, 44]), East LEFT on [35, 44],
    // and MIDDLE on [33, 39]: whenever the head faces `expectedDir` at tick start while the player
    // stands on `holdTile`, Flame Wall rolls produce blank attacks with zero walls (re-priming if Olm
    // randomly turns back to MIDDLE from y=44).
    for (const { side, primeTile, holdTile, expectedDir, seed } of [
      {
        side: 'west' as const,
        primeTile: [30, 38] as Coordinate,
        holdTile: [30, 44] as Coordinate,
        expectedDir: 'LEFT' as const,
        seed: 103,
      },
      {
        side: 'east' as const,
        primeTile: [35, 50] as Coordinate,
        holdTile: [35, 44] as Coordinate,
        expectedDir: 'LEFT' as const,
        seed: 104,
      },
      {
        side: 'east' as const,
        primeTile: [33, 39] as Coordinate,
        holdTile: [33, 39] as Coordinate,
        expectedDir: 'MIDDLE' as const,
        seed: 105,
      },
    ]) {
      const engine = createOlmHazardEngine(
        { olmAttacks: true, olmSpecials: true, olmStartPhase: 'head', olmSide: side },
        primeTile,
        seed,
      );
      let readyAttacks = 0;
      let blanks = 0;
      for (let t = 1; t <= 480; t++) {
        const facing = olmState(engine).headDirection === expectedDir;
        const ready = facing && engine.getState().playerPosition[1] === holdTile[1];
        engine.advanceTick(facing ? holdTile : primeTile);
        if (!ready) continue;
        expect(olmState(engine).flameWalls ?? []).toHaveLength(0);
        if (headAttackedThisTick(engine)) readyAttacks++;
        if (isBlankHeadAttack(engine, engine.getLastTickEvents())) blanks++;
      }
      expect(readyAttacks, `${side} ${expectedDir} attacks`).toBeGreaterThan(10);
      expect(blanks, `${side} ${expectedDir} blanks at ${holdTile}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('never shoves the player onto a Flame Wall that starts to block on the same tick', () => {
    // A Crystal Burst erupting as a wall starts to block could otherwise shove the player onto a wall
    // tile and the leap move them again in the same tick (policy: one forced move a tick).
    for (let seed = 1; seed <= 12; seed++) {
      const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [34, 44], seed);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-burst' });
      for (let t = 1; t <= 2; t++) engine.advanceTick([34, 44]);
      // Cast on tick 2, so its walls (rows 43 and 45) start to block on tick 4, the eruption tick.
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      engine.advanceTick([34, 44]);
      engine.advanceTick([34, 44]);
      const state = engine.getState();
      const forcedMoves = engine.getLastTickEvents().filter((ev) => ev.type === 'player_forced_move');
      const sources = state.damageHistory.map((h) => h.source);
      expect(sources, `seed ${seed}`).toContain('OlmCrystalBurst');
      expect(forcedMoves, `seed ${seed}`).toHaveLength(1);
      expect(state.playerPosition[1], `seed ${seed}`).toBe(44);
      expect(sources, `seed ${seed}`).not.toContain('OlmFlameWall');
    }
  });

  describe('Flame state cleanup', () => {
    const STAND: Coordinate = [32, 44];
    const fires = (engine: SimulationEngine) =>
      engine.getState().npcs.filter((npc) => npc.npcTypeId === OLM_FIRE_WALL_NPC_ID);

    /**
     * A Head Phase wall standing with its Fires and one of them being doused, a Deep Burn burning and
     * another in flight (set as its cast sets it: there is no Deep Burn trigger).
     */
    function flameStateUnderway() {
      const engine = createOlmHazardEngine({ olmSpecials: false, olmStartPhase: 'head' }, STAND, 32);
      carryItems(engine, WATER_STRIKE_RUNES);
      const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      sendDeepBurn(encounter, engine.currentTick + 1);
      for (let t = 0; t < 4; t++) engine.advanceTick(STAND);
      const fire = fires(engine).find((npc) => npc.position[0] === 32 && npc.position[1] === 45);
      if (!fire) throw new Error('No Fire on [32, 45]');
      engine.applyAction({ type: 'npcInteraction', targetId: fire.id });
      engine.advanceTick(STAND);
      expect(hasGameMessage(engine, 'You douse the flame.')).toBe(true);
      sendDeepBurn(encounter, engine.currentTick + 2);

      expect(flameWallsOf(engine)).toHaveLength(1);
      expect(fires(engine)).toHaveLength(20);
      expect(Reflect.get(encounter, 'pendingDouses')).toHaveLength(1);
      expect(olmState(engine).burnTicksRemaining).toBeGreaterThan(0);
      expect(isWalkable(33, 45)).toBe(false);
      return { engine, encounter };
    }

    /** No Flame state left now, nor any of it acting on the `ticks` ticks after. */
    function expectFlameCleared(engine: SimulationEngine, encounter: GreatOlmEncounter, ticks: number) {
      for (let t = 0; t <= ticks; t++) {
        if (t > 0) engine.advanceTick(STAND);
        expect(flameWallsOf(engine), `+${t}`).toEqual([]);
        expect(olmState(engine).burnTicksRemaining ?? 0, `+${t}`).toBe(0);
        expect(Reflect.get(encounter, 'pendingDouses'), `+${t}`).toEqual([]);
        expect(encounter['playerState']('player').deepBurnLandTick, `+${t}`).toBeNull();
        expect(fires(engine), `+${t}`).toEqual([]);
        for (let x = 28; x <= 37; x++) {
          expect(isWalkable(x, 43) && isWalkable(x, 45), `${x} +${t}`).toBe(true);
        }
        if (t === 0) continue; // The last tick's events are the state's own.
        const events = engine.getLastTickEvents();
        expect(graphicsOf(events, OLM_SPOTANIMS.burnSpot), `+${t}`).toEqual([]);
        expect(
          chatLinesOf(events).filter((line) => /infects|burning|Burn with me|douse|scorched|leap/.test(line.text)),
          `+${t}`,
        ).toEqual([]);
        expect(
          events.filter((event) => event.type === 'overhead_text'),
          `+${t}`,
        ).toEqual([]);
      }
    }

    it('clears it on victory (policy: in the game it plays out)', () => {
      const { engine, encounter } = flameStateUnderway();
      engine.setBossHp(0);
      engine.advanceTick(STAND);
      expect(olmState(engine).isComplete).toBe(true);
      // Decided: the closeout runs on for a few ticks, then the engine stops.
      expectFlameCleared(engine, encounter, 5);
    });

    it('clears it on a phase jump', () => {
      const { engine, encounter } = flameStateUnderway();
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase: 1 });
      expectFlameCleared(engine, encounter, 12);
    });

    it('clears it on a reset', () => {
      const { engine, encounter } = flameStateUnderway();
      engine.reset(STAND, engine.getRunConfig());
      expectFlameCleared(engine, encounter, 12);
    });
  });

  describe('a portal on a Flame Wall', () => {
    // A maintainer's recollection of the live game: a portal can stand in or on a wall, and a player warped
    // onto a wall is pushed out of it. How (tick, tile, damage, line) mirrors the leap, by policy.
    /** A Flame Wall around row 44 and a portal on `portalTile`, warping at cast + 8. */
    function portalOnWall(portalTile: Coordinate, portalDelay: number, seed = 97) {
      const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], seed);
      const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      const wallCast = engine.getState().currentTick;
      for (let t = 0; t < portalDelay; t++) engine.advanceTick([33, 44]);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const portals = Reflect.get(encounter, 'portals') as { x: number; y: number; castTick: number }[];
      portals[0] = { ...portals[0], x: portalTile[0], y: portalTile[1] };
      const warpTick = portals[0].castTick + 8;
      while (engine.getState().currentTick < warpTick) engine.advanceTick([33, 44]);
      return { engine, wallCast, warpTick };
    }

    it('pushes a player warped onto a blocking wall tile out of it on the warp tick, as a leap', () => {
      // Wall cast on tick 0 blocks from tick 2; the portal cast then warps on tick 8, onto wall row 45.
      const { engine, wallCast, warpTick } = portalOnWall([33, 45], 0);
      expect(warpTick - wallCast).toBe(8);
      const state = engine.getState();
      const events = engine.getLastTickEvents();
      expect(state.playerPosition).toEqual([33, 46]);
      expect(engine.didLastTickDiscardWalkTarget()).toBe(true);
      expect(events.filter((ev) => ev.type === 'player_forced_move')).toMatchObject([
        { from: [33, 45], to: [33, 46], sequenceId: OLM_KNOCKBACK_SEQ },
      ]);
      const leapHits = state.damageHistory.filter((h) => h.source === 'OlmFlameWall');
      expect(leapHits).toHaveLength(1);
      expect(leapHits[0].baseDamage).toBeGreaterThanOrEqual(5);
      expect(leapHits[0].baseDamage).toBeLessThanOrEqual(10);
      expect(chatLinesOf(events)).toEqual([
        { text: 'As you had no pairing... you are taken to a random spot.' },
        { text: 'You leap away from the flame, getting slightly scorched in the process.' },
      ]);
      // The portal's own damage still lands a tick later, and off the corridor row there is no scorch.
      engine.advanceTick([33, 46]);
      expect(engine.getState().damageHistory.filter((h) => h.source === 'OlmPortal')).toHaveLength(1);
      while (engine.getState().currentTick < wallCast + 11) engine.advanceTick([33, 46]);
      expect(engine.getState().damageHistory.filter((h) => h.source === 'OlmFlameWall')).toHaveLength(1);
    });

    it('pushes into the corridor where the tile outward is not open floor', () => {
      // Corridor row 50: wall rows 49 and 51, and the NE rock [37, 52] beyond [37, 51].
      const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [37, 50], 94);
      const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const portals = Reflect.get(encounter, 'portals') as { x: number; y: number; castTick: number }[];
      portals[0] = { ...portals[0], x: 37, y: 51 };
      for (let t = 0; t < 8; t++) engine.advanceTick([36, 50]);
      expect(engine.getLastTickEvents().filter((ev) => ev.type === 'player_forced_move')).toMatchObject([
        { from: [37, 51], to: [37, 50] },
      ]);
      expect(engine.getState().playerPosition).toEqual([37, 50]);
    });

    it('leaves a warp onto a wall tile before it blocks to the ordinary leap at cast + 2', () => {
      // The portal is cast 7 ticks before the wall, so it warps a tick after the wall's cast.
      const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], 97);
      const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const portals = Reflect.get(encounter, 'portals') as { x: number; y: number; castTick: number }[];
      portals[0] = { ...portals[0], x: 33, y: 45 };
      for (let t = 0; t < 7; t++) engine.advanceTick([33, 44]);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      const wallCast = engine.getState().currentTick;
      engine.advanceTick([33, 44]);
      // The warp, onto a wall tile not yet blocking: no push.
      expect(engine.getState().playerPosition).toEqual([33, 45]);
      expect(engine.getLastTickEvents().some((ev) => ev.type === 'player_forced_move')).toBe(false);
      expect(engine.getState().damageHistory.some((h) => h.source === 'OlmFlameWall')).toBe(false);
      // Cast + 2: the wall blocks and the ordinary leap moves the player once.
      engine.advanceTick([33, 45]);
      expect(engine.getState().currentTick).toBe(wallCast + 2);
      expect(engine.getLastTickEvents().filter((ev) => ev.type === 'player_forced_move')).toMatchObject([
        { from: [33, 45], to: [33, 46], sequenceId: OLM_KNOCKBACK_SEQ },
      ]);
      expect(engine.getState().damageHistory.filter((h) => h.source === 'OlmFlameWall')).toHaveLength(1);
    });

    it('leaves a warp onto a wall tile on the tick the wall starts to block to its leap, moving the player once', () => {
      // The portal is cast 6 ticks before the wall, so it warps at the wall's cast + 2.
      const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], 97);
      const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const portals = Reflect.get(encounter, 'portals') as { x: number; y: number; castTick: number }[];
      portals[0] = { ...portals[0], x: 33, y: 45 };
      for (let t = 0; t < 6; t++) engine.advanceTick([33, 44]);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      const wallCast = engine.getState().currentTick;
      engine.advanceTick([33, 44]);
      engine.advanceTick([33, 44]);
      expect(engine.getState().currentTick).toBe(wallCast + 2);
      expect(engine.getState().currentTick).toBe(portals[0].castTick + 8);
      const events = engine.getLastTickEvents();
      expect(events.filter((ev) => ev.type === 'player_forced_move')).toMatchObject([
        { from: [33, 45], to: [33, 46], sequenceId: OLM_KNOCKBACK_SEQ },
      ]);
      expect(engine.getState().playerPosition).toEqual([33, 46]);
      expect(isWalkable(33, 46)).toBe(true);
      expect(isWalkable(33, 45)).toBe(false);
      expect(engine.getState().damageHistory.filter((h) => h.source === 'OlmFlameWall')).toHaveLength(1);
      expect(chatLinesOf(events)).toEqual([
        { text: 'As you had no pairing... you are taken to a random spot.' },
        { text: 'You leap away from the flame, getting slightly scorched in the process.' },
      ]);
    });

    it('leaps off the wall that blocks a shared row tile, not an overlapping one whose Fire there was doused', () => {
      // Debug walls: A around row 44 (rows 43 and 45), cast on tick 0; B around row 46 (rows 45 and 47),
      // cast on tick 1 once the player has run into its corridor. A's Fire on [33, 45] is doused, so
      // only B closes that tile; a warp onto it leaps away from B's corridor, to [33, 44].
      const engine = createOlmHazardEngine({ olmAttacks: false, olmSpecials: false }, [33, 44], 97);
      carryItems(engine, WATER_STRIKE_RUNES);
      const encounter = Reflect.get(engine, 'encounter') as GreatOlmEncounter;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      engine.advanceTick([33, 46]);
      expect(engine.getState().playerPosition).toEqual([33, 46]);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-flame-wall' });
      engine.advanceTick([33, 46]);
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-portal' });
      const portals = Reflect.get(encounter, 'portals') as { x: number; y: number; castTick: number }[];
      portals[0] = { ...portals[0], x: 33, y: 45 };
      while (engine.currentTick < 4) engine.advanceTick([33, 46]);
      const walls = Reflect.get(encounter, 'flameWalls') as {
        corridorY: number;
        fires: { actorId: string; tile: Coordinate }[];
      }[];
      expect(walls.map((fw) => fw.corridorY)).toEqual([44, 46]);
      const doused = walls[0].fires.find((fire) => fire.tile[0] === 33 && fire.tile[1] === 45);
      if (!doused) throw new Error('No Fire of wall A on [33, 45]');
      engine.applyAction({ type: 'npcInteraction', targetId: doused.actorId });
      engine.advanceTick([33, 46]);
      expect(hasGameMessage(engine, 'You douse the flame.')).toBe(true);
      while (engine.currentTick < portals[0].castTick + 8) engine.advanceTick([33, 46]);
      expect(isWalkable(33, 45)).toBe(false);
      expect(engine.getLastTickEvents().filter((ev) => ev.type === 'player_forced_move')).toMatchObject([
        { from: [33, 45], to: [33, 44], sequenceId: OLM_KNOCKBACK_SEQ },
      ]);
    });

    it('leaves a player warped into the corridor there, to be scorched at expiry', () => {
      const { engine, wallCast } = portalOnWall([30, 44], 0);
      expect(engine.getState().playerPosition).toEqual([30, 44]);
      expect(engine.getLastTickEvents().some((ev) => ev.type === 'player_forced_move')).toBe(false);
      while (engine.getState().currentTick < wallCast + 11) engine.advanceTick([30, 44]);
      expect(engine.getState().damageHistory.filter((h) => h.source === 'OlmFlameWall')).toHaveLength(1);
      expect(chatLinesOf(engine.getLastTickEvents())).toContainEqual({
        text: 'You are scorched by the imbued flames.',
      });
    });
  });
});
