import { describe, expect, it } from 'vitest';
import { chebyshevDistance } from '../../../core/coordinates';
import type { EncounterGraphicCue, NpcProjectileCue } from '../../../core/events/encounterVisual';
import type { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import type { Coordinate } from '../../../types/simulation';
import { isOlmMainFloorTile, OLM_TARGETED_CRYSTALS_CAST_EVENT, olmMouthTile } from '../constants';
import {
  OLM_CRYSTAL_BOMB_HITS,
  OLM_CRYSTAL_BOMB_LIVE_LOBS,
  OLM_TARGETED_CRYSTAL_LETHAL_HIT,
  OLM_TARGETED_CRYSTALS_FALL_TRACE,
  OLM_TARGETED_CRYSTALS_THROUGH_FALLS,
} from './fixtures/olmCrystalPhaseCapture';
import { FACED_FLOOR_INDEX_RANGES } from './fixtures/olmSpecialsCapture';
import {
  advanceToTick,
  chatLinesOf,
  createOlmHazardEngine,
  graphicsOf,
  isInFloorIndexStrata,
  LANCE_GEAR,
  olmState,
  positionOf,
  projectilesOf,
  restoreArenaGlobalsAfterEach,
  stepTick,
  tileOf,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();

const makeEngine = createOlmHazardEngine;

describe('Great Olm Crystal phase', () => {
  it('opens a Crystal phase with "The Great Olm rises with the power of crystal.", crystal in magenta', () => {
    // RSProx `sub-820`, `sub-843`, `sub-3282`, `sub-3285`, `sub-3389` (Challenge Mode): `<col=ff00ff>crystal</col>`.
    const engine = makeEngine({ olmElement: 'crystal' }, [33, 44], 5);
    engine.advanceTick([33, 44]);
    expect(chatLinesOf(engine.getLastTickEvents())).toEqual([
      { text: 'The Great Olm rises with the power of ' },
      { text: 'crystal', color: '#ff00ff' },
      { text: '.' },
    ]);
    engine.advanceTick([33, 44]);
    expect(chatLinesOf(engine.getLastTickEvents())).toEqual([]);
  });

  it('casts Targeted Falling Crystals with the cry, the red target line and 324, then drops 11 from cast + 2, two ticks apart', () => {
    const stand: Coordinate = [35, 44];
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal' }, stand, 17);
    advanceToTargetedCrystalsCast(engine, stand);
    const castEvents = engine.getLastTickEvents();
    const snap = olmState(engine);
    expect(chatLinesOf(castEvents).filter((line) => line.text.includes('Great Olm'))).toEqual([
      { text: 'The Great Olm sounds a cry...' },
      // `<col=ff0000>` (RSProx 2/2).
      { text: 'The Great Olm has chosen you as its target - watch out!', color: '#ff0000' },
    ]);
    // Its launch sound's origin: the mouth tile (RSProx: every cast).
    expect(castEvents.filter((ev) => ev.type === OLM_TARGETED_CRYSTALS_CAST_EVENT).map(positionOf)).toEqual([
      olmMouthTile(snap.side, snap.headDirection),
    ]);

    const drops: [number, NpcProjectileCue][] = [];
    const auras: number[] = [graphicsOf(castEvents, OLM_SPOTANIMS.targetedCrystalAura).length > 0 ? 0 : -1];
    const shatters: [number, EncounterGraphicCue][] = [];
    const hits: [number, number][] = [];
    const hitLines: number[] = [];
    for (let offset = 1; offset <= 26; offset++) {
      const tick = stepTick(engine, stand);
      const events = engine.getLastTickEvents();
      for (const p of projectilesOf(events, OLM_SPOTANIMS.targetedCrystal)) drops.push([offset, p]);
      for (const g of graphicsOf(events, OLM_SPOTANIMS.targetedCrystalAura)) {
        expect(g.target).toEqual({ kind: 'attached', actorId: 'player' });
        auras.push(offset);
      }
      for (const g of graphicsOf(events, OLM_SPOTANIMS.targetedCrystalShatter)) shatters.push([offset, g]);
      for (const h of engine.getState().damageHistory) {
        if (h.tick === tick && h.source === 'OlmTargetedCrystal') hits.push([offset, h.baseDamage]);
      }
      if (chatLinesOf(events).some((line) => line.text === 'The falling crystal shatters into you.'))
        hitLines.push(offset);
    }

    const dropOffsets = Array.from({ length: 11 }, (_, i) => 2 + 2 * i);
    expect(drops.map(([offset]) => offset)).toEqual(dropOffsets);
    // Every nominal aura pulse, by policy: the game sends another graphic on the player instead of one.
    expect(auras).toEqual([0, ...dropOffsets]);
    for (const [, drop] of drops) {
      // RSProx: sd 0, ed 60, sh 1000, eh 0, slope 10, progress 64, from above a tile next to the target.
      expect(drop).toMatchObject({
        target: { kind: 'tile', position: stand },
        startDelayCycles: 0,
        endDelayCycles: 60,
        slope: 10,
        startOffset: 64,
        startHeight: 1000,
        endHeight: 0,
      });
      const source: Coordinate = [Math.floor(drop.sourcePosition[0]), Math.floor(drop.sourcePosition[1])];
      expect(chebyshevDistance(source, stand)).toBe(1);
    }
    expect(shatters.map(([offset]) => offset)).toEqual(dropOffsets.map((o) => o + 2));
    for (const [, shatter] of shatters) expect(shatter).toMatchObject({ target: { position: stand }, height: 10 });
    // A player standing still is hit by every one, for 10–20, with its line.
    expect(hits.map(([offset]) => offset)).toEqual(dropOffsets.map((o) => o + 2));
    for (const [, damage] of hits) {
      expect(damage).toBeGreaterThanOrEqual(10);
      expect(damage).toBeLessThanOrEqual(20);
    }
    expect(hitLines).toEqual(dropOffsets.map((o) => o + 2));
    // The one live hit under 10 was capped by the player's HP, not a lower roll.
    expect(OLM_TARGETED_CRYSTAL_LETHAL_HIT.damage).toBe(Math.min(10, OLM_TARGETED_CRYSTAL_LETHAL_HIT.hpBefore));
  });

  it("drops each targeted crystal on the target's start-of-tick tile and hits only a player who starts the landing tick on it", () => {
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal' }, [35, 44], 17);
    const castTick = advanceToTargetedCrystalsCast(engine, [35, 44]);
    // Step one tile a tick around a 3-tile loop, then stand still: drops on a tile the player is
    // leaving, landings beside the player, and landings on them.
    const loop: Coordinate[] = [
      [34, 44],
      [34, 45],
      [35, 45],
    ];
    const positions = new Map<number, Coordinate>([[castTick, [...engine.getState().playerPosition] as Coordinate]]);
    const drops: [number, Coordinate][] = [];
    const hitTicks = new Set<number>();
    for (let offset = 1; offset <= 26; offset++) {
      const tick = stepTick(engine, offset <= 14 ? loop[offset % loop.length] : [35, 45]);
      positions.set(tick, [...engine.getState().playerPosition] as Coordinate);
      for (const p of projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.targetedCrystal)) {
        drops.push([tick, tileOf(p.target)]);
      }
      if (engine.getDamageHistory().some((h) => h.tick === tick && h.source === 'OlmTargetedCrystal')) {
        hitTicks.add(tick);
      }
    }
    expect(drops).toHaveLength(11);
    let movedOnDropTick = 0;
    let besideOnLanding = 0;
    let hitOnLanding = 0;
    for (const [tick, target] of drops) {
      // The tile the player started the drop tick on, not the one they reach during it.
      expect(target).toEqual(positions.get(tick - 1));
      if (chebyshevDistance(positions.get(tick)!, target) > 0) movedOnDropTick++;
      const landingStart = positions.get(tick + 1)!;
      const onTile = chebyshevDistance(landingStart, target) === 0;
      expect(hitTicks.has(tick + 2)).toBe(onTile);
      if (onTile) hitOnLanding++;
      else if (chebyshevDistance(landingStart, target) === 1) besideOnLanding++;
    }
    expect(movedOnDropTick).toBeGreaterThan(0);
    expect(besideOnLanding).toBeGreaterThan(0);
    expect(hitOnLanding).toBeGreaterThan(0);
  });

  it('lobs 1 Crystal Bomb in P1 and 2 in P3, flight 46 + 10 per tile, shown from the landing tick and all detonating at cast + 11', () => {
    for (const { phase, seed, count } of [
      { phase: '1', seed: 3, count: 1 },
      { phase: '3', seed: 14, count: 2 },
    ]) {
      const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal', olmStartPhase: phase }, [35, 44], seed);
      let castTick = -1;
      let bombs: NpcProjectileCue[] = [];
      for (let i = 0; i < 80 && castTick < 0; i++) {
        const tick = stepTick(engine, [35, 44]);
        bombs = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.crystalBombProjectile).filter(
          (p) => p.startDelayCycles > 0,
        );
        if (bombs.length > 0) castTick = tick;
      }
      expect(castTick).toBeGreaterThan(0);
      expect(bombs).toHaveLength(count);
      // No chat line goes with a Crystal Bomb (RSProx: every cast).
      expect(chatLinesOf(engine.getLastTickEvents()).filter((l) => /bomb/i.test(l.text))).toEqual([]);
      const snap = olmState(engine);
      const mouth = olmMouthTile(snap.side, snap.headDirection);
      const tiles = bombs.map((p) => tileOf(p.target));
      expect(new Set(tiles.map(String)).size).toBe(count);
      for (const p of bombs) {
        const tile = tileOf(p.target);
        // RSProx: progress 0, end height 0; the start height is the head's for its facing (below).
        expect(p).toMatchObject({
          sourcePosition: [mouth[0] + 0.5, mouth[1] + 0.5],
          startDelayCycles: 32,
          slope: 5,
          startOffset: 0,
          endHeight: 0,
        });
        expect(p.endDelayCycles).toBe(46 + 10 * chebyshevDistance(mouth, tile));
      }

      const shownFrom = new Map<string, number>();
      const detonations: [number, EncounterGraphicCue][] = [];
      for (let offset = 1; offset <= 13; offset++) {
        const tick = stepTick(engine, [35, 44]);
        for (const bomb of olmState(engine).crystalBombs ?? []) {
          if (!shownFrom.has(`${bomb.x},${bomb.y}`)) shownFrom.set(`${bomb.x},${bomb.y}`, tick);
          expect(bomb.ticksRemaining).toBe(castTick + 11 - tick);
        }
        for (const g of graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.crystalBombExplode)) {
          detonations.push([tick - castTick, g]);
        }
      }
      for (const p of bombs) {
        const [x, y] = tileOf(p.target);
        expect(shownFrom.get(`${x},${y}`)).toBe(castTick + Math.ceil(p.endDelayCycles / 30));
      }
      expect(detonations.map(([offset, g]) => [offset, tileOf(g.target), g.height])).toEqual(
        tiles.map((tile) => [11, tile, 40]),
      );
      expect(olmState(engine).crystalBombs).toEqual([]);
    }
  });

  it('gives a bomb the fuse left after its flight: 6 to 9 ticks, 9 on a tile beside the mouth', () => {
    // Live kills: every lob by distance, its LOC shown from ceil(flight / 30) in the later timing (a tick
    // earlier in the other) and the cast detonating at + 11 (+ 10).
    const fuses = new Map<number, number>();
    for (const { distance, endDelayCycles, later, earlier } of OLM_CRYSTAL_BOMB_LIVE_LOBS) {
      expect(endDelayCycles).toBe(46 + 10 * distance);
      expect(later.landOffset).toBe(Math.ceil(endDelayCycles / 30));
      expect(earlier.landOffset).toBe(later.landOffset - 1);
      expect(10 - earlier.landOffset).toBe(11 - later.landOffset);
      fuses.set(11 - later.landOffset, (fuses.get(11 - later.landOffset) ?? 0) + later.completed + earlier.completed);
    }
    expect([...fuses].sort(([a], [b]) => a - b)).toEqual([
      [6, 126],
      [7, 135],
      [8, 106],
      [9, 16],
    ]);

    // Seed 19 lobs the bomb beside the mouth: 56 cycles, shown from cast + 2, detonating at cast + 11.
    const stand: Coordinate = [32, 44];
    const engine = makeEngine({}, stand, 19);
    const castTick = engine.currentTick;
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
    // The trigger lobs on the current tick; its cues join that tick's events.
    const lobs = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.crystalBombProjectile);
    expect(lobs).toHaveLength(1);
    const [lob] = lobs;
    const mouth: Coordinate = [Math.floor(lob.sourcePosition[0]), Math.floor(lob.sourcePosition[1])];
    expect(chebyshevDistance(mouth, tileOf(lob.target))).toBe(1);
    expect(lob.endDelayCycles).toBe(56);
    let shown = -1;
    let detonated = -1;
    for (let offset = 1; offset <= 12; offset++) {
      const t = stepTick(engine, stand);
      if (shown < 0 && (olmState(engine).crystalBombs ?? []).length > 0) shown = t;
      if (graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.crystalBombExplode).length > 0) detonated = t;
    }
    expect(shown - castTick).toBe(2);
    expect(detonated - castTick).toBe(11);
  });

  it('lobs every Crystal Bomb at stratified tiles over the floor the head faces, in index order, facing south, the middle and north', () => {
    const mouthRows = new Map<number, Set<number>>();
    // RSProx and live kills: the lob starts at the head's height for its facing.
    const startHeights = new Map<string, Set<number>>();
    for (const phase of ['1', '3'] as const) {
      for (const stand of [
        [33, 37],
        [33, 44],
        [33, 51],
      ] as Coordinate[]) {
        for (let seed = 1; seed <= 2; seed++) {
          const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal', olmStartPhase: phase }, stand, seed);
          // Two casts of each run: he faces where the player stands.
          for (let t = 0, casts = 0; t < 400 && casts < 2; t++) {
            stepTick(engine, stand);
            const bombs = projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.crystalBombProjectile).filter(
              (p) => p.startDelayCycles > 0,
            );
            if (bombs.length === 0) continue;
            casts++;
            const mouthRow = Math.floor(bombs[0].sourcePosition[1]) as keyof typeof FACED_FLOOR_INDEX_RANGES;
            const [lo, hi] = FACED_FLOOR_INDEX_RANGES[mouthRow];
            expect(bombs).toHaveLength(phase === '1' ? 1 : 2);
            expect(
              isInFloorIndexStrata(
                bombs.map((p) => tileOf(p.target)),
                lo,
                hi,
              ),
            ).toBe(true);
            mouthRows.set(bombs.length, (mouthRows.get(bombs.length) ?? new Set()).add(mouthRow));
            const facing = olmState(engine).headDirection;
            for (const p of bombs) startHeights.set(facing, (startHeights.get(facing) ?? new Set()).add(p.startHeight));
          }
        }
      }
    }
    expect([...(mouthRows.get(1) ?? [])].sort()).toEqual([42, 44, 46]);
    expect([...(mouthRows.get(2) ?? [])].sort()).toEqual([42, 44, 46]);
    expect(Object.fromEntries([...startHeights].map(([facing, heights]) => [facing, [...heights]]))).toEqual({
      MIDDLE: [340],
      LEFT: [360],
      RIGHT: [355],
    });
  });

  it('deals 15 per tile inside 3 tiles of a Crystal Bomb, judged on the start-of-tick tile', () => {
    // [Chebyshev distance at the start of the detonation tick, cardinal or diagonal, step taken during it,
    // expected damage].
    const cases: [number, 'cardinal' | 'diagonal', 'stay' | 'onto', readonly number[]][] = [
      [0, 'cardinal', 'stay', [60]],
      [1, 'cardinal', 'stay', [45]],
      [2, 'cardinal', 'stay', [30]],
      [3, 'cardinal', 'stay', [15]],
      [4, 'cardinal', 'stay', []],
      // The range is a square: (3, 3) off is 3 tiles, as live kills show (fixture `OLM_CRYSTAL_BOMB_HITS`).
      [1, 'diagonal', 'stay', [45]],
      [3, 'diagonal', 'stay', [15]],
      [4, 'diagonal', 'stay', []],
      // Stepping onto the bomb on its detonation tick does not change the damage.
      [2, 'cardinal', 'onto', [30]],
      [4, 'cardinal', 'onto', []],
    ];
    for (const [distance, direction, step, expected] of cases) {
      const engine = makeEngine({}, [32, 44], 33);
      const castTick = engine.currentTick;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
      advanceToTick(engine, castTick + 5, [32, 44]);
      const [bomb] = olmState(engine).crystalBombs ?? [];
      if (!bomb) throw new Error('The bomb had not landed by cast + 5');
      const offsets: Coordinate[] =
        direction === 'cardinal'
          ? [
              [-distance, 0],
              [distance, 0],
              [0, -distance],
              [0, distance],
            ]
          : [
              [-distance, -distance],
              [-distance, distance],
              [distance, -distance],
              [distance, distance],
            ];
      const stand = offsets
        .map(([dx, dy]): Coordinate => [bomb.x + dx, bomb.y + dy])
        .find(([x, y]) => isOlmMainFloorTile(x, y) && y >= 35);
      if (!stand) throw new Error(`No floor tile ${distance} ${direction} from the bomb`);
      advanceToTick(engine, castTick + 10, stand);
      expect(engine.getState().playerPosition).toEqual(stand);
      const tick = stepTick(engine, step === 'onto' ? [bomb.x, bomb.y] : stand);
      if (step === 'onto') expect(engine.getState().playerPosition).not.toEqual(stand);
      expect(tick).toBe(castTick + 11);
      expect(
        engine
          .getDamageHistory()
          .filter((h) => h.source === 'OlmCrystalBomb')
          .map((h) => [h.tick, h.baseDamage]),
      ).toEqual(expected.map((damage) => [castTick + 11, damage]));
    }
  });

  it('hits once per Crystal Bomb in range', () => {
    // Live kills: one hit per bomb within 3 tiles (Chebyshev) at 15 * (4 - d), capped only by the HP left.
    for (const { note, hpBefore, bombOffsets, damage } of OLM_CRYSTAL_BOMB_HITS) {
      let hp = hpBefore;
      const expected = bombOffsets
        .map((offset) => chebyshevDistance(offset, [0, 0]))
        .filter((d) => d <= 3)
        .map((d) => 15 * (4 - d))
        .sort((a, b) => a - b)
        .map((full) => {
          const dealt = Math.min(full, hp);
          hp -= dealt;
          return dealt;
        });
      expect(
        [...damage].sort((a, b) => a - b),
        note,
      ).toEqual(expected);
    }

    // A pair lands one bomb in each half of the faced floor; take the first cast whose two are close
    // enough for one tile to be in range of both.
    for (let seed = 1; seed <= 40; seed++) {
      const engine = makeEngine({ olmStartPhase: '3' }, [32, 44], seed);
      const castTick = engine.currentTick;
      engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
      advanceToTick(engine, castTick + 5, [32, 44]);
      const bombs = olmState(engine).crystalBombs ?? [];
      expect(bombs).toHaveLength(2);
      // The floor tile nearest both, so that each bomb's own ring applies.
      let stand: Coordinate = [32, 44];
      let best = Number.POSITIVE_INFINITY;
      for (let x = 28; x <= 37; x++) {
        for (let y = 35; y <= 51; y++) {
          const worst = Math.max(...bombs.map((b) => chebyshevDistance([x, y], [b.x, b.y])));
          if (worst < best) [best, stand] = [worst, [x, y]];
        }
      }
      if (best > 3) continue;
      advanceToTick(engine, castTick + 11, stand);
      const damage = engine
        .getDamageHistory()
        .filter((h) => h.source === 'OlmCrystalBomb')
        .map((h) => h.baseDamage)
        .sort((a, b) => a - b);
      const expected = bombs.map((b) => 15 * (4 - chebyshevDistance(stand, [b.x, b.y]))).sort((a, b) => a - b);
      expect(damage).toEqual(expected);
      return;
    }
    throw new Error('No Crystal Bomb pair within 3 tiles of one floor tile');
  });

  it('keeps a Crystal Bomb lobbed just before a head fall: it lands and detonates during the transition', () => {
    const mechanics = { olmAttacks: true, olmSpecials: false, olmMageHandDead: true };
    const engine = makeEngine(mechanics, [37, 40], 86);
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    // A generous limit for a lance against the Left Claw alone; the claw's HP shows how far it got.
    const fightLimit = 400;
    for (let t = 0; t < fightLimit && olmState(engine).transitionTicks === 0; t++) stepTick(engine, [37, 40]);
    if (olmState(engine).transitionTicks === 0) {
      const claw = engine.getState().npcs.find((n) => n.id === OLM_LEFT_CLAW_ACTOR_ID);
      throw new Error(`No head fall within ${fightLimit} ticks (Left Claw HP ${claw?.hp ?? 'gone'})`);
    }
    engine.setAttackTarget(null);
    // The fall comes on the last transition tick above the 34 to the rise; lob the bomb the tick before.
    const fallTick = engine.currentTick + olmState(engine).transitionTicks - 34;
    advanceToTick(engine, fallTick - 1, [37, 40]);
    expect(engine.getState().npcs.some((n) => n.id === OLM_HEAD_ACTOR_ID)).toBe(true);
    const castTick = engine.currentTick;
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
    let shown = -1;
    let detonated = -1;
    while (engine.currentTick < castTick + 12) {
      const tick = stepTick(engine, [37, 40]);
      if (shown < 0 && (olmState(engine).crystalBombs ?? []).length > 0) shown = tick;
      if (graphicsOf(engine.getLastTickEvents(), OLM_SPOTANIMS.crystalBombExplode).length > 0) detonated = tick;
    }
    expect(engine.getState().npcs.some((n) => n.id === OLM_HEAD_ACTOR_ID)).toBe(false);
    // In flight when the head fell (it lands 2–5 ticks after the lob).
    expect(shown).toBeGreaterThan(fallTick);
    expect(detonated).toBe(castTick + 11);
  });

  it('runs a Targeted Falling Crystals stream through a P1/P2 head fall to its 11th drop', () => {
    // Live kills: every cast running at a fall dropped and shattered all 11, on the usual cadence.
    for (const { timing, fallOffset, dropOffsets, shatterOffsets } of OLM_TARGETED_CRYSTALS_THROUGH_FALLS) {
      const cadence = Array.from({ length: 11 }, (_, i) => (timing === 'later' ? 2 : 1) + 2 * i);
      expect(dropOffsets).toEqual(cadence);
      expect(shatterOffsets).toEqual(cadence.map((o) => o + 2));
      expect(dropOffsets.filter((o) => o >= fallOffset).length).toBeGreaterThan(0);
    }
    const trace = OLM_TARGETED_CRYSTALS_FALL_TRACE;
    expect(trace.dropTiles).toHaveLength(11);
    // Each hit is its drop's landing (2 ticks after it) on that drop's tile; one is the drop on the fall
    // tick itself, landing after the fall.
    for (const hit of trace.hits) expect(trace.dropTiles[(hit.offset - 4) / 2]).toEqual(hit.tile);
    expect(trace.hits.map((hit) => hit.offset)).toContain(trace.fallOffset + 2);
    expect(trace.lastShatterOffset).toBe(24);

    const stand: Coordinate = [37, 40];
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal', olmMageHandDead: true }, stand, 17);
    engine.setEquipment(LANCE_GEAR);
    engine.setSelectedAttackStyleIndex(0);
    const cast = advanceToTargetedCrystalsCast(engine, stand);
    // One lance hit kills the last claw, so the head falls a few drops into the stream.
    const world = Reflect.get(engine, 'worldState') as WorldState;
    world.getNpc(OLM_LEFT_CLAW_ACTOR_ID)!.vitals.hp = 1;
    engine.setAttackTarget(OLM_LEFT_CLAW_ACTOR_ID);
    let fallTick = -1;
    const drops: number[] = [];
    const shatters: number[] = [];
    const hits: number[] = [];
    // The transition's ambient crystals: the same fall from the ceiling, but `1357` with a shadow.
    const ambient: number[] = [];
    while (engine.currentTick < cast + 26) {
      const tick = stepTick(engine, stand);
      const events = engine.getLastTickEvents();
      if (fallTick < 0 && olmState(engine).head.state === 'fallen') fallTick = tick;
      for (const p of projectilesOf(events, OLM_SPOTANIMS.targetedCrystal)) {
        expect(tileOf(p.target)).toEqual(stand);
        drops.push(tick);
      }
      for (const _ of graphicsOf(events, OLM_SPOTANIMS.targetedCrystalShatter)) shatters.push(tick);
      if (projectilesOf(events, OLM_SPOTANIMS.fallingCrystal).some((p) => p.startDelayCycles === 0)) ambient.push(tick);
      for (const h of engine.getState().damageHistory) {
        if (h.tick === tick && h.source === 'OlmTargetedCrystal') hits.push(tick);
      }
    }
    const cadence = Array.from({ length: 11 }, (_, i) => cast + 2 + 2 * i);
    // The fall lands on a drop tick, as in each of the later timing's live cases, and that drop still comes.
    expect(cadence.slice(1, -1)).toContain(fallTick);
    expect(drops).toEqual(cadence);
    expect(shatters).toEqual(cadence.map((tick) => tick + 2));
    // The player never moved, so every landing hits, those after the fall included.
    expect(hits).toEqual(cadence.map((tick) => tick + 2));
    expect(hits.filter((tick) => tick > fallTick).length).toBeGreaterThan(0);
    // The transition's waves still start at fall + 6 while the stream runs.
    expect(ambient[0]).toBe(fallTick + 6);
  });

  it('stops a Targeted Falling Crystals stream, its crystal in flight included, and clears Crystal Bombs at a phase jump', () => {
    const stand: Coordinate = [35, 44];
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal' }, stand, 17);
    const cast = advanceToTargetedCrystalsCast(engine, stand);
    advanceToTick(engine, cast + 2, stand);
    // The first crystal is falling: it would land, and hit the still player, at cast + 4.
    expect(projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.targetedCrystal)).toHaveLength(1);
    const jumpTick = engine.currentTick;
    engine.executeEncounterCommand({ encounter: 'great_olm', type: 'trigger-crystal-bomb' });
    expect(engine.executeEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase: 2 })).toBe(true);
    const after = { casts: 0, drops: 0, shatters: 0, hits: 0, bombsShown: 0, detonations: 0 };
    for (let t = 0; t < 24; t++) {
      stepTick(engine, stand);
      const events = engine.getLastTickEvents();
      if (chatLinesOf(events).some((l) => l.text === 'The Great Olm sounds a cry...')) after.casts++;
      after.drops += projectilesOf(events, OLM_SPOTANIMS.targetedCrystal).length;
      after.shatters += graphicsOf(events, OLM_SPOTANIMS.targetedCrystalShatter).length;
      after.bombsShown += (olmState(engine).crystalBombs ?? []).length;
      after.detonations += graphicsOf(events, OLM_SPOTANIMS.crystalBombExplode).length;
    }
    after.hits = engine.getDamageHistory().filter((h) => h.tick > jumpTick && h.source === 'OlmTargetedCrystal').length;
    expect(after).toEqual({ casts: 0, drops: 0, shatters: 0, hits: 0, bombsShown: 0, detonations: 0 });
  });

  it('drops a running Targeted Falling Crystals stream, its crystal in flight included, on a reset', () => {
    const stand: Coordinate = [35, 44];
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal' }, stand, 17);
    const cast = advanceToTargetedCrystalsCast(engine, stand);
    advanceToTick(engine, cast + 2, stand);
    expect(projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.targetedCrystal)).toHaveLength(1);
    engine.reset(stand, engine.getRunConfig());
    // Through the old stream's remaining drops and landings (to cast + 24). The fresh fight's 3-attack
    // phase-start lockout keeps a new cast out of that window.
    const after = { drops: 0, shatters: 0, hits: 0, casts: 0 };
    for (let t = 0; t < 24; t++) {
      const tick = stepTick(engine, stand);
      const events = engine.getLastTickEvents();
      if (chatLinesOf(events).some((l) => l.text === 'The Great Olm sounds a cry...')) after.casts++;
      after.drops += projectilesOf(events, OLM_SPOTANIMS.targetedCrystal).length;
      after.shatters += graphicsOf(events, OLM_SPOTANIMS.targetedCrystalShatter).length;
      after.hits += engine
        .getDamageHistory()
        .filter((h) => h.tick === tick && h.source === 'OlmTargetedCrystal').length;
    }
    expect(after).toEqual({ drops: 0, shatters: 0, hits: 0, casts: 0 });
  });

  it('skips Targeted Falling Crystals drops while Special Attacks is off and keeps their cadence', () => {
    const stand: Coordinate = [35, 44];
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal' }, stand, 17);
    const cast = advanceToTargetedCrystalsCast(engine, stand);
    const drops: number[] = [];
    while (engine.currentTick < cast + 24) {
      const tick = engine.currentTick + 1;
      // Off from the third drop's tick through the sixth's.
      if (tick === cast + 6) engine.setMechanicsConfig({ olmSpecials: false });
      if (tick === cast + 13) engine.setMechanicsConfig({ olmSpecials: true });
      stepTick(engine, stand);
      for (const _ of projectilesOf(engine.getLastTickEvents(), OLM_SPOTANIMS.targetedCrystal)) drops.push(tick - cast);
    }
    expect(drops).toEqual([2, 4, 14, 16, 18, 20, 22]);
  });

  it('fires no crystal attacks with Special Attacks off: no Targeted Falling Crystals stream starts', () => {
    const engine = makeEngine({ olmAttacks: true, olmElement: 'crystal', olmSpecials: false }, [35, 44], 17);
    for (let t = 0; t < 400; t++) {
      stepTick(engine, [35, 44]);
      const events = engine.getLastTickEvents();
      expect(chatLinesOf(events).map((l) => l.text)).not.toContain('The Great Olm sounds a cry...');
      expect(projectilesOf(events, OLM_SPOTANIMS.targetedCrystal)).toEqual([]);
      expect(projectilesOf(events, OLM_SPOTANIMS.crystalBombProjectile)).toEqual([]);
      expect(olmState(engine).crystalBombs ?? []).toEqual([]);
    }
  });
});

/** Advances until Targeted Falling Crystals are cast (its first chat line) and returns the cast tick. */
function advanceToTargetedCrystalsCast(engine: SimulationEngine, walkTarget: Coordinate): number {
  for (let i = 0; i < 120; i++) {
    const tick = stepTick(engine, walkTarget);
    if (chatLinesOf(engine.getLastTickEvents()).some((l) => l.text === 'The Great Olm sounds a cry...')) return tick;
  }
  throw new Error('No Targeted Falling Crystals cast within 120 ticks');
}
