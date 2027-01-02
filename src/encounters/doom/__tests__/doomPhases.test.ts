import { describe, expect, it } from 'vitest';
import type { NpcActor } from '../../../core/actors/NpcActor';
import { layBurnStack } from '../../../core/combat/burnStacks';
import type { CombatSystem } from '../../../core/combat/CombatSystem';
import { applyNpcPoison } from '../../../core/combat/npcPoison';
import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import { TickEvents } from '../../../core/events/TickEvents';
import { BOOK_OF_THE_DEAD_ITEM_ID } from '../../../core/thralls/thrallData';
import { getMonsterFormulaStats } from '../../../data/monsterData';
import { doomLarvaState } from '../../../npcs/doom/actors';
import type { Coordinate } from '../../../types/simulation';
import { DOOM_FLOOR_TILES, tileKey } from '../arena';
import { DOOM_BOSS_ID as BOSS, DOOM_MESSAGES, DOOM_SHIELD_HP } from '../constants';
import { DOOM_CLIPS } from '../DoomEncounter';
import {
  attack,
  type DoomRun,
  type DoomTraceRow,
  equip,
  DOOM_FIXTURE_ITEMS as ITEM,
  spec,
  startDoomRun,
  use,
  walk,
} from '../trace';
import {
  findRun,
  killDoom,
  QUIET,
  restoreArenaAfterEach,
  SAFE,
  setDoomHp,
  toBurrow,
  toShield,
  toSurface,
  toT0,
} from './doomTestKit';
import { DOOM_OBSERVED as SEEN } from './fixtures/doomObservations';

restoreArenaAfterEach();

const apart = (a: Coordinate, b: Coordinate) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
/** His centre tile: the middle of his 5 by 5 footprint from (29, 35). */
const CENTRE: Coordinate = [31, 37];
const OWN_HP = Math.floor(SEEN.hitpoints * 0.7);

const shotsAt = (rows: readonly DoomTraceRow[], id: string) =>
  rows.filter((row) => row.playerShot?.target === id).map((row) => row.engineTick);
/** The tick of the player's next shot at the Doom, stepping with the Doom as the target. */
function nextDoomShot(run: DoomRun): number {
  const first = run.step([attack()]);
  if (first.playerShot?.target === BOSS) return first.engineTick;
  const rows = run.stepUntil((row) => row.playerShot?.target === BOSS, 12);
  return rows[rows.length - 1]!.engineTick;
}
/** The bow's own delay: the ticks between two shots running at the Doom. */
function bowDelay(bow: number): number {
  const run = startDoomRun({ seed: 4, mechanics: QUIET });
  run.step([equip(bow)]);
  for (let tick = 0; tick < 6; tick++) run.step();
  const first = nextDoomShot(run);
  return nextDoomShot(run) - first;
}

/** Raises the thrall `spell` names. */
function castThrall(run: DoomRun, spell: string): void {
  run.player.inventory[27] = { id: BOOK_OF_THE_DEAD_ITEM_ID };
  run.engine.applyAction({ type: 'castThrall', spellName: spell });
  run.step();
  expect(run.world.getOwnedNpcs()).toHaveLength(1);
}
/** Five burn stacks on him: a pulse of 5 `firstPulseDelayTicks` ticks on. */
function burn(run: DoomRun, firstPulseDelayTicks: number): void {
  for (let stack = 0; stack < 5; stack++)
    layBurnStack({
      target: run.boss()!,
      sourceId: run.player.id,
      origin: 'special-attack',
      severity: 'normal',
      pulses: 4,
      tick: run.world.tick,
      firstPulseDelayTicks,
    });
}
/** Poison on him that pulses for 4 on the next tick, laid whatever his form is immune to. */
function poisoned(run: DoomRun): void {
  run.boss()!.poison = { sourceId: run.player.id, severity: 20, nextPulseTick: run.world.tick + 1 };
}
const struckIn = (run: DoomRun) =>
  run.engine.getLastTickEvents().filter((event) => event.type === 'doom_struck').length;

describe('demonic larvae outside the shield', () => {
  const withLarva = () => findRun({ mechanics: SAFE }, (row) => row.larvae.length > 0, 120);

  it('drop giant, as ranged or magic ones', () => {
    const { run, rows } = withLarva();
    const [larva] = rows[rows.length - 1]!.larvae;
    expect(['range', 'magic']).toContain(larva!.style);
    expect(run.world.getNpc(larva!.id)?.vitals.hp).toBe(4);
  });

  it('one that steps onto his centre is taken in the tick after: it heals him and hits the player together (RSP; BL)', () => {
    const { run } = withLarva();
    // Short of full health, so that the heals show, and over the three quarters that bring his shield up.
    setDoomHp(run, SEEN.hitpoints - 100);
    const rows = run.stepUntil((row) => row.demonicCharge > 0, 80);
    const leak = rows[rows.length - 1]!;
    expect(leak.larvae).toEqual([]);
    // RSP: 113 of 113 leaks come the tick after the larva's step onto his centre; BL: one tick recorded there.
    expect(rows[rows.length - 2]!.larvae.map((larva) => larva.tile)).toEqual([CENTRE]);
    expect(rows[rows.length - 3]!.larvae.map((larva) => larva.tile)).not.toEqual([CENTRE]);
    // W-S: a giant's penalties are tripled. With no stacks: 30 healed, 3 dealt, on one tick, and three stacks.
    expect(leak.bossHp).toBe(SEEN.hitpoints - 100 + 30);
    expect(leak.damage).toContainEqual({ source: 'DoomLarvaLeak', damage: 3, prayedCorrectly: null });
    expect(leak.demonicCharge).toBe(3);
  });

  it('a giant counts for three: the stacks are added to three times the base, and it leaves three (RSP; BL)', () => {
    const { run } = withLarva();
    setDoomHp(run, SEEN.hitpoints - 100);
    run.stepUntil((row) => row.demonicCharge === 3, 80);
    const before = run.boss()!.vitals.hp;
    const rows = run.stepUntil((row) => row.demonicCharge > 3, 400);
    const leak = rows[rows.length - 1]!;
    // RSP: giant leaks of 30, 30, 36 and 38 at 0, 0, 6 and 8 stacks, the counter up by three each time. Not
    // three times the whole: that would be 39 and 12 here.
    expect(leak.bossHp).toBe(before + 30 + 3);
    expect(leak.damage).toContainEqual({ source: 'DoomLarvaLeak', damage: 3 + 3, prayedCorrectly: null });
    expect(leak.demonicCharge).toBe(6);
  });

  it('one with a killing hit on its way is not taken in: it stays on his centre and dies there (RSP; BL)', () => {
    /** A ranged giant brought to its last point, stepped to the tick before it steps onto his centre. */
    const toLastStep = () => {
      const { run, rows } = findRun(
        { mechanics: SAFE },
        (row) => row.larvae.some((larva) => larva.style === 'range'),
        160,
      );
      const { id, style } = rows[rows.length - 1]!.larvae[0]!;
      run.step([equip(ITEM.twistedBow)]);
      run.world.getNpc(id)!.vitals.hp = 1;
      // It steps every second tick: a tile from his centre on the tick of a step, it is on it two ticks on.
      let last: DoomTraceRow | null = null;
      for (let tick = 0; tick < 80; tick++) {
        const row = run.step();
        const tile = row.larvae[0]!.tile;
        if (apart(tile, CENTRE) === 1 && last !== null && apart(last.larvae[0]!.tile, CENTRE) === 2) break;
        last = row;
      }
      run.step();
      return { run, id, style };
    };

    // Left alone it leaks the tick after it arrives.
    const idle = toLastStep();
    const arrived = idle.run.step();
    expect(arrived.larvae.map((larva) => larva.tile)).toEqual([CENTRE]);
    expect(idle.run.step().demonicCharge).toBe(3);

    // Shot on the tick it arrives, it stays while the arrow flies.
    const shot = toLastStep();
    expect(shot.style).toBe('range');
    const first = shot.run.step([attack({ id: shot.id })]);
    expect(first.larvae.map((larva) => larva.tile)).toEqual([CENTRE]);
    expect(first.playerShot?.target).toBe(shot.id);
    const landing = first.playerShot!.impactTick;
    // RSP: 4 of 4 such larvae were still on his centre when the hit landed, three ticks after arriving.
    expect(landing).toBeGreaterThan(first.engineTick + 1);
    const rows = shot.run.stepUntil((row) => row.engineTick === landing + 2, 12);
    for (const row of rows.filter((entry) => entry.engineTick < landing)) {
      expect(row.larvae.map((larva) => larva.tile)).toEqual([CENTRE]);
    }
    expect(rows.every((row) => row.demonicCharge === 0)).toBe(true);
    expect(rows.flatMap((row) => row.damage).map((entry) => entry.source)).not.toContain('DoomLarvaLeak');
    expect(shot.run.world.getNpc(shot.id)?.alive ?? false).toBe(false);
  });

  it('takes only its own style: a ranged giant falls to two demonbane arrows, a magic one shrugs them off', () => {
    const ranged = findRun({ mechanics: SAFE }, (row) => row.larvae.some((larva) => larva.style === 'range'), 160);
    const target = ranged.rows[ranged.rows.length - 1]!.larvae.find((larva) => larva.style === 'range')!;
    // Demonbane on a larva waives the attack delay, so arrows go out every tick until it dies: two land.
    const first = ranged.run.step([attack({ id: target.id })]);
    const killed = ranged.run.stepUntil(() => !ranged.run.world.getNpc(target.id)?.alive, 20);
    const death = killed[killed.length - 1]!.engineTick;
    const landed = [first, ...killed].filter((row) => row.playerShot !== null && row.playerShot.impactTick <= death);
    expect(landed.length).toBe(2);

    const magic = findRun({ mechanics: SAFE }, (row) => row.larvae.some((larva) => larva.style === 'magic'), 160);
    const other = magic.rows[magic.rows.length - 1]!.larvae.find((larva) => larva.style === 'magic')!;
    magic.run.step([attack({ id: other.id })]);
    const rows = magic.run.stepUntil((row) => row.messages.includes(DOOM_MESSAGES.larvaResists), 12);
    expect(rows[rows.length - 1]!.messages).toContain(DOOM_MESSAGES.larvaResists);
    expect(magic.run.world.getNpc(other.id)?.vitals.hp).toBe(4);
  });
});

describe('attacking a larva', () => {
  /** A run with a giant of `style` alive, the player holding `bow` with no attack delay left to run. */
  function withGiant(style: 'range' | 'magic', bow: number = ITEM.twistedBow) {
    const found = findRun({ mechanics: SAFE }, (row) => row.larvae.some((larva) => larva.style === style), 160);
    const target = found.rows[found.rows.length - 1]!.larvae.find((larva) => larva.style === style)!;
    found.run.step([equip(bow)]);
    // Long enough for whatever delay the bow came in with to run out.
    for (let tick = 0; tick < 6; tick++) found.run.step();
    return { run: found.run, id: target.id };
  }
  it('can be shot every tick whatever delay is running, and the player holds fire once the killing shot is on its way', () => {
    const { run, id } = withGiant('range');
    const first = run.step([attack({ id })]);
    const rows = [first, ...run.stepUntil(() => !run.world.getNpc(id)?.alive, 20)];
    for (let tick = 0; tick < 4; tick++) rows.push(run.step());
    const shots = shotsAt(rows, id);
    // W-S: "may be attacked on attack cooldown". RSP-1164: the Bow of Faerdhinen fired on two ticks running at a
    // 2-hitpoint larva, and no more. A giant has 4, and a bow that is not demonbane takes 1 a shot.
    expect(shots).toEqual([0, 1, 2, 3].map((index) => first.engineTick + index));
    expect(run.world.getNpc(id)?.alive ?? false).toBe(false);
  });

  it('is shot while the delay of a shot at the Doom runs: the tick after it', () => {
    const { run, id } = withGiant('range', ITEM.scorchingBow);
    const doom = nextDoomShot(run);
    const row = run.step([attack({ id })]);
    expect(row.engineTick).toBe(doom + 1);
    expect(row.playerShot?.target).toBe(id);
  });

  it('adds no delay with a demonbane bow: the next shot at the Doom comes when the last one at him allows', () => {
    // BL: after demonbane or Eye attacks on larvae and volatile earth, the next shot at the Doom with the same bow
    // came at the earlier shot's own delay or later, never sooner (46 of 46).
    const delay = bowDelay(ITEM.scorchingBow);
    const { run, id } = withGiant('range', ITEM.scorchingBow);
    const doom = nextDoomShot(run);
    // Two demonbane arrows kill a giant: the ticks after the shot at the Doom.
    const larva = [run.step([attack({ id })]), run.step()];
    expect(shotsAt(larva, id)).toEqual([doom + 1, doom + 2]);
    expect(nextDoomShot(run)).toBe(doom + delay);
  });

  it.each([
    ['the Scorching bow', ITEM.scorchingBow],
    ['holy water', ITEM.holyWater],
  ])('lets the next shot go the tick after one of %s at a larva when no delay was running', (_name, weapon) => {
    const { run, id } = withGiant('range', weapon);
    const larva = run.step([attack({ id })]);
    expect(larva.playerShot?.target).toBe(id);
    expect(nextDoomShot(run)).toBe(larva.engineTick + 1);
  });

  it("adds the bow's own delay with a bow that is not demonbane, from the shot at the larva", () => {
    // W-S: "non-demonbane attacks incur the weapon's attack delay afterwards". BL: a Twisted bow shot at a volatile
    // earth, then the Doom 5 ticks on (3 of 3).
    const delay = bowDelay(ITEM.twistedBow);
    const { run, id } = withGiant('range');
    const doom = nextDoomShot(run);
    const larva = run.step([attack({ id })]);
    expect(larva.engineTick).toBe(doom + 1);
    expect(larva.playerShot?.target).toBe(id);
    expect(nextDoomShot(run)).toBe(larva.engineTick + delay);
  });

  describe('a shot at a larva praying against it (W-L, W-D: the change that kept its delay was reverted)', () => {
    /** The first shot at the larva: the player may have a step to take before it. */
    function shootLarva(run: DoomRun, id: string): DoomTraceRow {
      let row = run.step([attack({ id })]);
      for (let tick = 0; tick < 3 && row.playerShot?.target !== id; tick++) row = run.step();
      expect(row.playerShot?.target).toBe(id);
      return row;
    }

    it('with a demonbane bow deals nothing and adds no delay', () => {
      const delay = bowDelay(ITEM.scorchingBow);
      const { run, id } = withGiant('magic', ITEM.scorchingBow);
      const doom = nextDoomShot(run);
      const larva = shootLarva(run, id);
      expect(larva.engineTick).toBeLessThan(doom + delay);
      const rows = [run.step([attack()]), ...run.stepUntil((row) => row.engineTick === doom + delay + 2, 12)];
      expect(shotsAt(rows, BOSS)).toEqual([doom + delay]);
      expect(rows.flatMap((row) => row.messages)).toContain(DOOM_MESSAGES.larvaResists);
      expect(run.world.getNpc(id)?.vitals.hp).toBe(4);
    });

    it('with a plain bow deals nothing and leaves its own delay, shorter than the one running or not', () => {
      const delay = bowDelay(ITEM.twistedBow);
      const { run, id } = withGiant('magic');
      const doom = nextDoomShot(run);
      // Three ticks more on the delay of the shot at him.
      run.step([use(ITEM.anglerfish)]);
      const larva = shootLarva(run, id);
      expect(larva.engineTick + delay).toBeLessThan(doom + delay + 3);
      expect(nextDoomShot(run)).toBe(larva.engineTick + delay);
      expect(run.world.getNpc(id)?.vitals.hp).toBe(4);
    });

    it('is not held back: a demonbane bow goes on firing at it, on ticks running', () => {
      const { run, id } = withGiant('magic', ITEM.scorchingBow);
      const first = shootLarva(run, id);
      const shots = shotsAt([first, ...Array.from({ length: 6 }, () => run.step())], id);
      // A step after the larva costs a tick or two of the seven.
      expect(shots.length).toBeGreaterThanOrEqual(5);
    });
  });

  describe('holding fire on one already killed (policy 21)', () => {
    /** Shoots at the first ranged larva of the shield until fire is held on it, or null where none drops. */
    function shootAtRanged(run: DoomRun) {
      let id: string | undefined;
      while (id === undefined && run.state().phase === 'shield')
        id = run.step().larvae.find((larva) => larva.style === 'range')?.id;
      if (id === undefined) return null;
      const hp = run.world.getNpc(id)!.vitals.hp;
      const rows = [run.step([attack({ id })])];
      const held = () => run.player.autoAttackPause?.targetId === id;
      while (!held() && run.world.getNpc(id)?.alive && run.state().phase === 'shield') rows.push(run.step());
      const landing = run.world.pendingHits.filter((hit) => hit.targetId === id).map((hit) => hit.impactTick);
      return { id, hp, rows, held: held() && landing.length > 0, last: Math.max(...landing) };
    }

    it("counts a thrall's hit for what it rolled, not as the player's attack of its tick", () => {
      let held = 0;
      for (let seed = 1; seed <= 40 && held < 4; seed++) {
        const run = startDoomRun({ seed, mechanics: SAFE });
        toShield(run);
        castThrall(run, 'Resurrect Greater Skeleton');
        // Superior Demonbane, which a ranged larva prays against: the thrall alone can hurt it.
        run.step([equip(ITEM.purgingStaff)]);
        const shot = shootAtRanged(run);
        if (!shot?.held) continue;
        held += 1;
        run.stepUntil((row) => row.engineTick >= shot.last, 12);
        expect(run.world.getNpc(shot.id)?.alive ?? false, `seed ${seed}`).toBe(false);
      }
      expect(held).toBeGreaterThan(0);
    });

    it("holds it for a thrall's killing hit too, and never while what is in the air leaves it alive", () => {
      const seen = { doomed: 0, alive: 0 };
      // Fights until both have been seen well past the counts asked for below.
      for (let seed = 1; seed <= 40 && (seen.doomed < 8 || seen.alive < 40); seed++) {
        const run = startDoomRun({ seed, mechanics: SAFE });
        toShield(run);
        castThrall(run, 'Resurrect Greater Skeleton');
        // A ranged larva prays against the staff's spell, so only the thrall's hits count.
        run.step([equip(ITEM.purgingStaff)]);
        let id: string | undefined;
        while (id === undefined && run.state().phase === 'shield')
          id = run.step().larvae.find((larva) => larva.style === 'range')?.id;
        if (id === undefined) continue;
        // From its first shot, in reach: a shot goes on every tick there is one to make.
        let row = run.step([attack({ id })]);
        for (let tick = 0; tick < 6 && row.playerShot === null; tick++) row = run.step();
        for (let tick = 0; tick < 14; tick++) {
          row = run.step();
          const larva = run.world.getNpc(id);
          if (!larva?.alive || run.player.attackTarget !== id || run.player.isMoving) break;
          const thralls = run.world.pendingHits
            .filter((hit) => hit.targetId === id && hit.sourceId !== run.player.id)
            .reduce((sum, hit) => sum + hit.rolledDamage, 0);
          const doomed = thralls >= larva.vitals.hp;
          expect(row.playerShot?.target ?? null, `seed ${seed}, tick ${row.engineTick}`).toBe(doomed ? null : id);
          seen[doomed ? 'doomed' : 'alive'] += 1;
        }
      }
      expect(seen.doomed).toBeGreaterThan(3);
      expect(seen.alive).toBeGreaterThan(20);
    });

    it('counts every hit of one launch: a glaive that hits twice is thrown once at a larva of two hitpoints', () => {
      let checked = 0;
      for (let seed = 1; seed <= 40 && checked < 3; seed++) {
        const run = startDoomRun({ seed, mechanics: SAFE });
        // Tonalztics of Ralos: two hits a throw, neither demonbane.
        run.engine.setEquipment({ weapon: 28922 });
        toShield(run);
        const shot = shootAtRanged(run);
        if (!shot?.held || shot.hp !== 2) continue;
        checked += 1;
        expect(shotsAt(shot.rows, shot.id), `seed ${seed}`).toHaveLength(1);
        const rows = run.stepUntil(() => !run.world.getNpc(shot.id)?.alive, 8);
        expect(shotsAt(rows, shot.id)).toEqual([]);
        expect(rows.at(-1)!.engineTick).toBe(shot.last);
      }
      expect(checked).toBe(3);
    });
  });

  it('crawls one tile over two ticks (RSP: every larva step is a crawl)', () => {
    const { run, rows } = findRun({ mechanics: SAFE }, (row) => row.larvae.length > 0, 120);
    const id = rows[rows.length - 1]!.larvae[0]!.id;
    const start = run.world.getNpc(id)!.position;
    run.stepUntil(() => {
      const at = run.world.getNpc(id)?.position;
      return at !== undefined && (at[0] !== start[0] || at[1] !== start[1]);
    }, 20);
    const larva = run.world.getNpc(id)!;
    expect(larva.crawlMovement).toEqual({
      from: start,
      to: larva.position,
      startTick: expect.any(Number),
    });
  });
});

describe("a larva's 30 ticks (RSP; BL)", () => {
  /** Every larva of a run through a shield phase and the burrow after it: the tick it dropped and the last it was seen. */
  const lives = (seed: number) => {
    const run = startDoomRun({ seed, mechanics: SAFE });
    toShield(run);
    const seen = new Map<string, { dropped: number; last: DoomTraceRow; tile: Coordinate }>();
    const rows: DoomTraceRow[] = [];
    // The shield stands its whole charge, the player idle: larvae drop to its end and are still out as he burrows.
    for (let tick = 0; tick < 90; tick++) {
      const row = run.step();
      rows.push(row);
      for (const larva of row.larvae) {
        const dropped = run.world.getNpc(larva.id)!.spawnTick!;
        seen.set(larva.id, { dropped, last: row, tile: larva.tile });
      }
    }
    return { run, rows, seen };
  };

  it('is all it has: one that has not reached him by then is gone, with no blast and no heal', () => {
    const spent: { dropped: number; last: DoomTraceRow; tile: Coordinate }[] = [];
    for (const seed of [3, 7]) {
      const { rows, seen } = lives(seed);
      const byTick = new Map(rows.map((row) => [row.engineTick, row]));
      for (const life of seen.values()) {
        // None is seen past the tick before its thirtieth.
        expect(life.last.engineTick - life.dropped).toBeLessThan(SEEN.larvaLifetime);
        if (life.last.engineTick - life.dropped !== SEEN.larvaLifetime - 1) continue;
        const gone = byTick.get(life.dropped + SEEN.larvaLifetime);
        if (!gone) continue;
        spent.push(life);
        // Removed on its thirtieth tick, wherever it had got to, and nothing comes of it.
        expect(gone.damage.map((hit) => hit.source)).not.toContain('DoomLarvaExplosion');
        expect(gone.damage.map((hit) => hit.source)).not.toContain('DoomLarvaLeak');
        const after = byTick.get(gone.engineTick + 1);
        expect(after?.damage.map((hit) => hit.source) ?? []).not.toContain('DoomLarvaExplosion');
      }
    }
    // The larvae of a shield left to its beam are out when he burrows, and do not last his runs.
    expect(spent.length).toBeGreaterThan(1);
  });

  it('does not follow him through a burrow: none of a shield phase is left by his second run', () => {
    const { run, rows } = lives(3);
    const burrowed = rows.find((row) => row.bossForm === 14709)!;
    const out = rows.filter((row) => row.engineTick >= burrowed.engineTick + SEEN.larvaLifetime);
    expect(out.length).toBeGreaterThan(0);
    for (const row of out) if (run.state().phase === 'burrow' || row.phase === 'burrow') expect(row.larvae).toEqual([]);
  });
});

describe('Scorching shackles on a larva', () => {
  it('lays its burn, which a larva takes whatever its style, and does not hold it', () => {
    // A playtester's check in the game (policy 29): the special does not bind a larva, and one of another style
    // still burns. Here a giant magic larva, which a bow does nothing to.
    const { run, rows } = findRun(
      { mechanics: SAFE },
      (row) => row.larvae.some((larva) => larva.style === 'magic'),
      160,
    );
    const { id, tile } = rows[rows.length - 1]!.larvae.find((larva) => larva.style === 'magic')!;
    expect(run.world.getNpc(id)!.npcTypeId).toBe(14789);
    const hitpoints = run.world.getNpc(id)!.vitals.hp;
    const energy = run.player.specialAttack.energy;
    run.step([spec(), attack({ id })]);
    const tiles = new Set<string>([String(tile)]);
    const burns: number[] = [];
    for (let tick = 0; tick < 10 && run.world.getNpc(id)?.alive; tick++) {
      run.step();
      const larva = run.world.getNpc(id);
      if (larva?.alive) tiles.add(String(larva.position));
      burns.push(
        ...run.engine
          .getLastTickEvents()
          .filter(
            (event): event is Extract<typeof event, { type: 'hitsplat_spawned' }> =>
              event.type === 'hitsplat_spawned' && event.targetId === id && event.hitsplatType === 'burn',
          )
          .map((event) => event.amount),
      );
    }
    expect(run.player.specialAttack.energy).toBe(energy - 25);
    // It crawls on, a tile every two ticks, through the 21 ticks the engine would have held it.
    expect(tiles.size).toBeGreaterThan(3);
    // And burns: a point a pulse, off its four hitpoints.
    expect(burns.length).toBeGreaterThan(1);
    expect(burns.every((amount) => amount === 1)).toBe(true);
    const left = run.world.getNpc(id);
    if (left?.alive) expect(left.vitals.hp).toBe(hitpoints - burns.length);
  });
});

describe('the demonic shield', () => {
  it('leaves the projection nothing but demonbane, which is judged by the weapon in hand and changes nothing', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toT0(run);
    const projected = () => {
      const landing = { landing: true };
      Reflect.set(run.encounter, 'landing', landing);
      const projection = run.engine.getAdjustedTheoreticalDps();
      expect(Reflect.get(run.encounter, 'landing')).toBe(landing);
      Reflect.set(run.encounter, 'landing', null);
      return projection;
    };
    expect(projected()?.maxHit).toBeGreaterThan(0);
    toShield(run);
    // The Scorching bow.
    expect(projected()?.maxHit).toBeGreaterThan(0);
    run.step([equip(ITEM.twistedBow)]);
    expect(run.state().phase).toBe('shield');
    expect(projected()).toMatchObject({ maxHit: 0, dps: 0 });
    expect(projected()?.maximumRolledDamagePerAttack).toBeGreaterThan(0);
  });

  it('comes up two ticks after the attack turn that finds him under three quarters health', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    const shield = toShield(run);
    expect(shield).toMatchObject({ bossForm: 14708, bossHp: DOOM_SHIELD_HP });
    expect(run.state().charge).toMatchObject({
      kind: 'shield',
      startTick: shield.engineTick,
      fireTick: shield.engineTick + 17,
    });
  });

  describe('under Infinite Boss Health (policy 40)', () => {
    const HELD = { ...QUIET, infiniteBossHealth: true } as const;

    const shooting = (last: DoomTraceRow | null) => (last === null || last.playerShot === null ? [attack()] : []);

    it('the shield still breaks, and the fight goes round again on the health he had', () => {
      const run = startDoomRun({ seed: 4, mechanics: HELD });
      toShield(run);
      const own = Math.floor(675 * 0.7);
      expect(run.boss()!.vitals.maxHp).toBe(DOOM_SHIELD_HP);

      const shield = run.stepUntil((row) => row.phase === 'burrow', 300, shooting);
      expect(shield.flatMap((row) => row.attacks).some(({ name }) => name === 'beam')).toBe(false);
      run.stepUntil((row) => row.bossForm === 14709, 10);
      expect(run.boss()!.vitals).toEqual({ hp: own, maxHp: 675 });

      // What the broken shield costs him, and a larva's blast, show and take nothing.
      const [px, py] = run.player.position;
      const after = [run.step([walk(px, py)]), run.step(), run.step()].flatMap((row) => row.bossHitsplats);
      expect(after.at(-1)).toBeGreaterThanOrEqual(4);
      const hazards: { kind: string; tick: number }[] = Reflect.get(run.encounter, 'hazards');
      hazards.push({ kind: 'blastDoom', tick: run.engine.currentTick + 1 });
      const [blast] = run.step().bossHitsplats;
      expect(blast).toBeGreaterThanOrEqual(5);
      expect(blast).toBeLessThanOrEqual(10);
      expect(run.boss()!.vitals.hp).toBe(own);

      toSurface(run);
      run.stepUntil(
        (row) => row.phase === 'shield',
        300,
        (last) => {
          if (run.boss()!.vitals.maxHp === 675) expect(run.boss()!.vitals.hp).toBe(own);
          return shooting(last);
        },
      );
    });

    it('a shot at his last hitpoint shows its whole hit, and gives its experience', () => {
      const run = startDoomRun({ seed: 4, mechanics: HELD });
      toT0(run);
      setDoomHp(run, 1);
      let experience = 0;
      const rows = run.stepUntil(
        (row) => {
          for (const event of run.engine.getLastTickEvents())
            if (event.type === 'xp_drop' && 'predictedHit' in event) experience += Number(event.predictedHit);
          return row.bossHitsplats.some((amount) => amount > 1);
        },
        40,
        (last) => (experience === 0 ? shooting(last) : []),
      );
      expect(rows.at(-1)?.bossHitsplats).toEqual([experience]);
      expect(run.boss()).toMatchObject({ alive: true, vitals: { hp: 1 } });
    });
  });

  describe('what a broken shield costs him (BL-D, RSP-1164)', () => {
    /** Breaks the shield `wait` ticks into it and returns the ticks of his shielded and his burrowed form. */
    function breakAfter(run: DoomRun, wait: number): { shielded: number; burrowed: number } {
      const shielded = toShield(run).engineTick;
      // A demonbane arrow now and then keeps his beam from firing while the shield stands.
      let last: DoomTraceRow | null = null;
      for (let tick = 0; tick < wait; tick++) last = run.step(tick % 8 === 0 && !last?.playerShot ? [attack()] : []);
      setDoomHp(run, 2);
      run.stepUntil(
        (row) => row.phase === 'burrow',
        40,
        (row) => (row === null || row.playerShot === null ? [attack()] : []),
      );
      // The player lets him be from here: a walk to their own tile drops the attack.
      const [px, py] = run.player.position;
      const stopped = run.step([walk(px, py)]);
      const rows = [stopped, ...run.stepUntil((row) => row.bossForm === 14709, 10)];
      return { shielded, burrowed: rows.find((row) => row.bossForm === 14709)!.engineTick };
    }

    it.each([
      4, 21, 40,
    ])('one hit two ticks after his burrowed form: 4, and 1 for every two ticks the shield stood (broken %i ticks in)', (wait) => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      const { shielded, burrowed } = breakAfter(run, wait);
      // He is burrowed five ticks after the shield breaks (facts spec): the hit comes seven after it.
      const broke = burrowed - 5;
      const before = run.boss()!.vitals.hp;
      const first = run.step();
      expect(first.bossHitsplats).toEqual([]);
      const hit = run.step();
      const cost = 4 + Math.floor((broke - shielded) / 2);
      expect(hit.engineTick).toBe(broke + 7);
      expect(hit.bossHitsplats).toEqual([cost]);
      expect(run.boss()!.vitals.hp).toBe(before - cost);
      // It sounds as any hit on him does, and sprays no acid: he is burrowed.
      expect(run.engine.getLastTickEvents().filter((event) => event.type === 'doom_struck')).toHaveLength(1);
      const acid = run.visuals().acid.length;
      for (let tick = 0; tick < 3; tick++) expect(run.step().bossHitsplats).toEqual([]);
      expect(run.visuals().acid.length).toBe(acid);
    });

    it('is never more than 50, however long the shield stood (W-S)', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      const { shielded, burrowed } = breakAfter(run, 100);
      expect(burrowed - 5 - shielded).toBeGreaterThan(93);
      run.step();
      expect(run.step().bossHitsplats).toEqual([50]);
    });

    it('costs him nothing when his beam ends the shield (BL-D: 3 of 3)', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      // Left alone the charge fires and the shield ends unbroken.
      const rows = run.stepUntil((row) => row.bossForm === 14709, 40);
      expect(rows.some((row) => row.attacks.some((entry) => entry.name === 'beam'))).toBe(true);
      const before = run.boss()!.vitals.hp;
      for (let tick = 0; tick < 6; tick++) expect(run.step().bossHitsplats).toEqual([]);
      expect(run.boss()!.vitals.hp).toBe(before);
    });

    it('never takes his last hitpoint', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      breakAfter(run, 21);
      setDoomHp(run, 3);
      run.step();
      const hit = run.step();
      expect(hit.bossHitsplats).toEqual([2]);
      expect(run.boss()!.vitals.hp).toBe(1);
      expect(run.state().phase).toBe('burrow');
    });
  });

  it('resists everything but demonbane, which also restarts his charge', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    run.step([equip(ITEM.twistedBow), attack()]);
    const plain = run.stepUntil((row) => row.messages.includes(DOOM_MESSAGES.shieldResists), 12);
    expect(plain[plain.length - 1]!.bossHitsplats).toEqual([0]);
    expect(run.boss()!.vitals.hp).toBe(DOOM_SHIELD_HP);
    const fireTick = run.state().charge!.fireTick;
    run.step([equip(ITEM.scorchingBow), attack()]);
    const bane = run.stepUntil((row) => row.bossHitsplats.some((amount) => amount > 0), 12);
    const hit = bane[bane.length - 1]!;
    expect(run.boss()!.vitals.hp).toBeLessThan(DOOM_SHIELD_HP);
    expect(run.state().charge).toMatchObject({
      kind: 'shield',
      startTick: hit.engineTick,
      fireTick: hit.engineTick + 17,
    });
    expect(hit.engineTick + 17).toBeGreaterThan(fireTick);
  });

  it('resists holy water, though it is demonbane (W-S)', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    run.step([equip(ITEM.holyWater), attack()]);
    const rows = run.stepUntil((row) => row.messages.includes(DOOM_MESSAGES.shieldResists), 12);
    expect(rows[rows.length - 1]!.bossHitsplats).toEqual([0]);
    expect(run.boss()!.vitals.hp).toBe(DOOM_SHIELD_HP);
  });

  it('left to charge, he fires the beam for 99, starts to burrow two ticks on and is burrowed five after that', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    const shield = toShield(run);
    const rows = run.stepUntil((row) => row.damage.some((entry) => entry.source === 'DoomBeam'), 30);
    const beam = rows[rows.length - 1]!;
    const fired = shield.engineTick + 17;
    expect(beam.engineTick).toBe(fired + 1);
    expect(beam.damage.find((entry) => entry.source === 'DoomBeam')?.damage).toBe(SEEN.beamDamage);
    // The shield is over. Until his burrowed form he keeps his shielded form and the shield's health on his bar
    // (RSP: the overlay changes to his own on the tick of his burrowed form, 38 of 38).
    expect(beam).toMatchObject({ phase: 'burrow', bossForm: 14708, bossHp: DOOM_SHIELD_HP });
    expect(run.state().shieldHp).toBe(DOOM_SHIELD_HP);
    expect(run.boss()!.hudShieldBar).toBe(true);
    const burrowing = run.stepUntil((row) => row.bossForm === 14709, 12);
    for (const row of burrowing.slice(0, -1)) expect(row).toMatchObject({ bossForm: 14708, bossHp: DOOM_SHIELD_HP });
    expect(burrowing[burrowing.length - 1]!.engineTick).toBe(fired + SEEN.burrowAfterShieldBeam + SEEN.burrowedForm);
    expect(burrowing[burrowing.length - 1]).toMatchObject({ phase: 'burrow', bossHp: OWN_HP });
    expect(run.state().shieldHp).toBeNull();
    expect(run.boss()!.hudShieldBar).toBeUndefined();
  });

  describe('a shield his beam ends stands until his burrowed form (RSP)', () => {
    /** Left alone until the beam lands: the row of the beam's hit, the shield unbroken and the burrow under way. */
    function toBeam(run: DoomRun): DoomTraceRow {
      toShield(run);
      const rows = run.stepUntil((row) => row.damage.some((entry) => entry.source === 'DoomBeam'), 30);
      return rows[rows.length - 1]!;
    }

    it('resists a weapon that is not demonbane, with its message, and his own health is untouched', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      run.step([equip(ITEM.twistedBow)]);
      const beam = run.stepUntil((row) => row.damage.some((entry) => entry.source === 'DoomBeam'), 30).at(-1)!;
      const rows = [run.step([attack()]), ...run.stepUntil((row) => row.bossForm === 14709, 12)];
      const shot = rows.find((row) => row.playerShot?.target === BOSS)!;
      // An attack starts on him as it would on the shield.
      expect(shot.engineTick).toBe(beam.engineTick + 1);
      const resisted = rows.find((row) => row.messages.includes(DOOM_MESSAGES.shieldResists))!;
      expect(resisted.bossForm).toBe(14708);
      expect(resisted.bossHitsplats).toEqual([0]);
      for (const row of rows.slice(0, -1)) expect(row.bossHp).toBe(DOOM_SHIELD_HP);
      expect(rows[rows.length - 1]).toMatchObject({ bossForm: 14709, bossHp: OWN_HP });
    });

    it('still loses health to demonbane, which restarts nothing, and his own health is untouched', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      const beam = toBeam(run);
      const rows = [run.step([attack()]), ...run.stepUntil((row) => row.bossForm === 14709, 12)];
      const hit = rows.find((row) => row.bossHitsplats.some((amount) => amount > 0))!;
      expect(hit.engineTick).toBeGreaterThan(beam.engineTick);
      expect(hit).toMatchObject({ bossForm: 14708, phase: 'burrow', charge: null });
      expect(hit.bossHp).toBe(DOOM_SHIELD_HP - hit.bossHitsplats.reduce((sum, amount) => sum + amount, 0));
      // He is burrowed when he would have been, with the health he had when the shield came up.
      const formed = rows[rows.length - 1]!;
      expect(formed.engineTick).toBe(beam.engineTick - 1 + SEEN.burrowAfterShieldBeam + SEEN.burrowedForm);
      expect(formed).toMatchObject({ bossForm: 14709, bossHp: OWN_HP });
    });
  });

  /** Shoots the shield, cut to its last points, until it breaks: the rows shot through and the break's row. */
  function breakShield(run: DoomRun): { shooting: DoomTraceRow[]; broken: DoomTraceRow } {
    toShield(run);
    setDoomHp(run, 2);
    const shooting = run.stepUntil(
      (row) => row.phase === 'burrow',
      40,
      (last) => (last === null || last.playerShot === null ? [attack()] : []),
    );
    // The hit that leaves the shield its last point breaks it, and he burrows on that very tick.
    const broken = shooting.at(-1)!;
    expect(broken.bossHp).toBe(1);
    expect(broken.bossHitsplats[0]).toBeGreaterThan(0);
    return { shooting, broken };
  }

  it("broken, he starts to burrow that tick and is burrowed five ticks on: the bar is the shield's until then, then his own", () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    const { shooting, broken } = breakShield(run);
    // The burrow clip and the rocks' fall go out on the break's own tick (RSP-1164).
    const visuals = run.engine.getLastTickEvents().filter(isEncounterVisualEvent);
    expect(visuals.flatMap((event) => event.animations).map((clip) => clip.clipId)).toContain(DOOM_CLIPS.burrow);
    expect(broken).toMatchObject({ phase: 'burrow', charge: null });
    // A hit that lands in the ticks after the break deals nothing, demonbane or not (policy 15).
    const rule = Reflect.get(run.encounter, 'resolveBossHit') as (...args: unknown[]) => number;
    const now = run.world.tick;
    for (const demonbane of [true, false]) {
      const launch = { style: 'range', demonbane, eye: false, holyWater: false, punishBonus: 0 };
      expect(rule.call(run.encounter, run.boss(), 40, 'range', launch, now, now)).toBe(0);
    }
    const rows = run.stepUntil((row) => row.bossForm === 14709, 10);
    expect(rows[rows.length - 1]!.engineTick).toBe(broken.engineTick + SEEN.burrowedForm);
    // RSP: the overlay keeps the shield's NPC and health, in the shield's colours, until his burrowed form. The
    // shield's last point is the simulator's zero (policy 31).
    const between = [...shooting, ...rows].filter(
      (row) => row.engineTick > broken.engineTick && row.engineTick < broken.engineTick + SEEN.burrowedForm,
    );
    expect(between).toHaveLength(SEEN.burrowedForm - 1);
    for (const row of between) expect(row).toMatchObject({ phase: 'burrow', bossForm: 14708, bossHp: 1 });
    // Nothing lands on him in those ticks, an arrow already in flight included: his own health is what it was.
    expect(between.flatMap((row) => row.bossHitsplats).reduce((sum, hit) => sum + hit, 0)).toBe(0);
    expect(rows[rows.length - 1]).toMatchObject({ phase: 'burrow', bossForm: 14709, bossHp: OWN_HP });
  });

  it('broken, no attack starts on him until his burrowed form: the attack under way is dropped and a click starts nothing', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    const { shooting, broken } = breakShield(run);
    // BL: no attack on him on the break's tick or the four after it, in 24 breaks.
    expect(shooting.filter((row) => row.engineTick >= broken.engineTick).map((row) => row.playerShot)).toEqual(
      shooting.filter((row) => row.engineTick >= broken.engineTick).map(() => null),
    );
    expect(run.player.attackTarget).toBeNull();
    // Clicked on every tick, he is shot on the first tick of his burrowed form and not before.
    const rows = run.stepUntil(
      (row) => row.playerShot !== null,
      12,
      () => [attack()],
    );
    const shot = rows[rows.length - 1]!;
    expect(shot.playerShot?.target).toBe(BOSS);
    expect(shot.engineTick).toBe(broken.engineTick + SEEN.burrowedForm);
    expect(shot.bossForm).toBe(14709);
  });

  it('broken and left alone, the player does not go on attacking him once he is burrowed: it takes a new click', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    const { broken } = breakShield(run);
    const rows = run.stepUntil((row) => row.engineTick === broken.engineTick + SEEN.burrowedForm + 6, 20);
    expect(rows.every((row) => row.playerShot === null)).toBe(true);
  });

  it('a larva that reaches his centre while the shield stands heals the shield, and his own health is untouched', () => {
    // RSP: the shield's health rises by each heal, and his own is what it was when his burrowed form appears
    // (38 of 38 shield phases, 13 of them with heals).
    const leak = (seed: number) => {
      const run = startDoomRun({ seed, mechanics: SAFE });
      toShield(run);
      const own = Reflect.get(run.encounter, 'realHp') as number;
      // Demonbane arrows keep his beam from firing and the shield short of full.
      run.step([attack()]);
      for (let tick = 0; tick < 80 && run.state().phase === 'shield'; tick++) {
        const before = run.boss()!.vitals.hp;
        const row = run.step();
        if (row.demonicCharge === 0) continue;
        const splats = run.engine
          .getLastTickEvents()
          .filter(
            (event): event is Extract<typeof event, { type: 'hitsplat_spawned' }> =>
              event.type === 'hitsplat_spawned' && event.targetId === BOSS,
          );
        const sum = (heal: boolean) =>
          splats
            .filter((event) => (event.hitsplatType === 'heal') === heal)
            .reduce((total, event) => total + event.amount, 0);
        return { run, own, before, row, healed: sum(true), hurt: sum(false) };
      }
      return null;
    };
    let found: ReturnType<typeof leak> = null;
    for (let seed = 1; seed <= 40 && found === null; seed++) {
      const entry = leak(seed);
      if (entry?.row.phase === 'shield' && entry.before <= DOOM_SHIELD_HP - 30) found = entry;
    }
    expect(found).not.toBeNull();
    // The first leak heals 10, or three times that from a giant that dropped before the shield came up.
    expect([10, 30]).toContain(found!.healed);
    expect(found!.row.bossHp).toBe(found!.before + found!.healed - found!.hurt);
    expect(Reflect.get(found!.run.encounter, 'realHp')).toBe(found!.own);
  });

  describe("the shield's last point (policy 31)", () => {
    it('is not taken by a burn, which never passes through the hit rule: he is not killed through the shield', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      setDoomHp(run, 3);
      burn(run, 1);
      const rows = Array.from({ length: 10 }, () => run.step());
      // Five stacks pulse for 5: the shield had 3, and keeps 1.
      expect(rows.flatMap((row) => row.bossHitsplats).filter((amount) => amount > 0)).toEqual([2]);
      expect(rows.every((row) => row.bossHp !== null && row.bossHp >= 1)).toBe(true);
      expect(run.boss()!.alive).toBe(true);
      expect(run.state().phase).toBe('shield');
    });

    it('nor by a burn and a poison pulse on one turn', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      setDoomHp(run, 6);
      burn(run, 1);
      poisoned(run);
      const row = run.step();
      // The burn's 5, and none of the poison's 4: that is his last point.
      expect(row.bossHitsplats).toEqual([5, 0]);
      expect(row).toMatchObject({ phase: 'shield', bossHp: 1 });
      expect(run.boss()!.alive).toBe(true);
    });

    it('nor in the ticks between its breaking and his burrowed form', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      const { broken } = breakShield(run);
      burn(run, 1);
      const rows = run.stepUntil((row) => row.bossForm === 14709, 10);
      expect(rows.slice(0, -1).every((row) => row.bossHp === 1)).toBe(true);
      expect(run.boss()!.alive).toBe(true);
      expect(rows[rows.length - 1]!.engineTick).toBe(broken.engineTick + SEEN.burrowedForm);
    });
  });

  describe('the grace period (W-S; BL)', () => {
    const acidHits = (row: DoomTraceRow) => row.damage.filter((entry) => entry.source === 'DoomAcidBlood').length;
    /** Acid under the player, who stands still, and on the tile east of them. */
    function standInAcid(run: DoomRun): Coordinate {
      const acid = Reflect.get(run.encounter, 'acid') as Set<string>;
      const [px, py] = run.player.position;
      acid.add(tileKey(px, py));
      acid.add(tileKey(px + 1, py));
      return [px, py];
    }

    it('from the tick the shield breaks to his burrowed form nothing of his hurts the player, acid included', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      const [px, py] = standInAcid(run);
      setDoomHp(run, 2);
      const shooting = run.stepUntil(
        (row) => row.phase === 'burrow',
        40,
        (last) => (last === null || last.playerShot === null ? [attack()] : []),
      );
      const broken = shooting.at(-1)!;
      expect(broken.bossHp).toBe(1);
      // BL: a player who began a tick on a pool lost health the tick before the break (2 of 2).
      const before = shooting.filter((row) => row.engineTick < broken.engineTick);
      expect(before.length).toBeGreaterThan(0);
      expect(before.map(acidHits)).toEqual(before.map(() => 1));
      // None on the break's own tick or after it (BL: 0 of 5), until his burrowed form.
      const rows = run.stepUntil((row) => row.bossForm === 14709, 10);
      const between = [...shooting, ...rows].filter(
        (row) => row.engineTick >= broken.engineTick && row.engineTick < broken.engineTick + SEEN.burrowedForm,
      );
      expect(between).toHaveLength(SEEN.burrowedForm);
      expect(between.flatMap((row) => row.damage)).toEqual([]);
      // The grace ends as his burrowed form appears (RSP-3340: an acid splat on that tick and the next; BL: health
      // lost the tick after it, 2 of 2): the pool under the player burns again from that tick, and stepping
      // onto the next one hurts on the tick after the step.
      const formed = rows[rows.length - 1]!;
      expect(formed.engineTick).toBe(broken.engineTick + SEEN.burrowedForm);
      expect(formed.damage.map((entry) => entry.source)).toEqual(['DoomAcidBlood']);
      run.step([walk(px + 1, py)]);
      expect(run.step().damage.map((entry) => entry.source)).toContain('DoomAcidBlood');
    });

    it('after his beam it starts as he starts to burrow: the beam and the acid of its two ticks still hurt (policy 13)', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      standInAcid(run);
      const charging = run.stepUntil((row) => row.phase === 'burrow', 30);
      const fired = charging[charging.length - 1]!;
      const rows = [fired, ...run.stepUntil((row) => row.bossForm === 14709, 12)];
      const at = (offset: number) => rows.find((row) => row.engineTick === fired.engineTick + offset)!;
      // The tick he fires and the tick the beam lands: acid as before, and the beam's 99.
      expect(acidHits(at(0))).toBe(1);
      expect(
        at(1)
          .damage.map((entry) => entry.source)
          .sort(),
      ).toEqual(['DoomAcidBlood', 'DoomBeam']);
      // From the burrow clip to the tick before his burrowed form: nothing.
      const burrowClip = SEEN.burrowAfterShieldBeam;
      for (let offset = burrowClip; offset < burrowClip + SEEN.burrowedForm; offset++)
        expect(at(offset).damage, `fired + ${offset}`).toEqual([]);
      expect(acidHits(at(burrowClip + SEEN.burrowedForm))).toBe(1);
    });
  });

  /**
   * The shield shot at by an idle player. `scene` picks a tick an arrow landed on it (each restarts the charge);
   * the run is then made again with the shield cut to its last points as that arrow comes in.
   */
  function brokenAt(scene: (row: DoomTraceRow, before: DoomTraceRow, earlier: DoomTraceRow) => boolean) {
    const shoot = (seed: number) => {
      const run = startDoomRun({ seed, mechanics: SAFE });
      toShield(run);
      return { run, first: run.step([attack()]) };
    };
    for (let seed = 1; seed <= 60; seed++) {
      const { run, first } = shoot(seed);
      const rows = [first];
      for (let tick = 0; tick < 60 && run.state().phase === 'shield'; tick++) rows.push(run.step());
      const index = rows.findIndex(
        (row, at) =>
          at > 1 &&
          row.phase === 'shield' &&
          row.charge?.startTick === row.engineTick &&
          scene(row, rows[at - 1]!, rows[at - 2]!),
      );
      if (index < 0) continue;
      const again = shoot(seed).run;
      again.stepUntil((row) => row.engineTick === rows[index]!.engineTick - 1, 80);
      setDoomHp(again, 2);
      return { run: again, untouched: rows[index]!, broken: again.step() };
    }
    throw new Error('No arrow lands on such a tick');
  }

  it('a hit that breaks it ends it before he acts: a larva on his centre that would leak that tick waits', () => {
    const on = (row: DoomTraceRow) => row.larvae.filter((larva) => apart(larva.tile, CENTRE) === 0).length;
    const { run, untouched, broken } = brokenAt(
      (row, before, earlier) => on(before) === 1 && on(earlier) === 0 && row.demonicCharge > before.demonicCharge,
    );
    expect(untouched.damage.map((hit) => hit.source)).toContain('DoomLarvaLeak');
    expect(broken).toMatchObject({ phase: 'burrow', bossHp: 1, damage: [] });
    // It stands there until his burrowed form, five ticks after the break, and leaks then (BL: 3 of 3).
    const rows = run.stepUntil((row) => row.bossForm === 14709, 10);
    expect(rows.at(-1)!.engineTick).toBe(broken.engineTick + SEEN.burrowedForm);
    for (const row of rows.slice(0, -1)) {
      expect(row).toMatchObject({ bossHp: 1, damage: [], demonicCharge: broken.demonicCharge });
      expect(on(row)).toBeGreaterThan(0);
    }
    expect(rows.at(-1)!.demonicCharge).toBeGreaterThan(broken.demonicCharge);
  });

  it('a hit that breaks it leaves no larva to drop on that tick', () => {
    const ids = (row: DoomTraceRow) => new Set(row.larvae.map((larva) => larva.id));
    const fresh = (row: DoomTraceRow, before: DoomTraceRow) => row.larvae.filter(({ id }) => !ids(before).has(id));
    const { run, broken, untouched } = brokenAt((row, before) => fresh(row, before).length > 0);
    const last = [...ids(untouched)].at(-1)!;
    expect(ids(broken).has(last)).toBe(false);
    expect(run.world.getNpc(last)).toBeNull();
  });

  describe("his orbs in the grace period (W-S: 'immune to all incoming damage')", () => {
    /** A rock's orbs, one landing on each tick from `from` to `to`, launched on the next. */
    function orbs(run: DoomRun, from: number, to: number): void {
      const next = run.world.tick + 1;
      const pending = Reflect.get(run.encounter, 'pendingRockAttacks') as unknown[];
      for (let tick = from; tick <= to; tick++)
        pending.push({ tick: next, style: 'magic', impactDelay: tick - next, source: [25, 30] });
    }
    const hitTicks = (rows: readonly DoomTraceRow[]) =>
      rows.filter((row) => row.damage.some((hit) => hit.source === 'DoomOfMokhaiotl')).map((row) => row.engineTick);

    it('land nothing from the tick the shield breaks to the tick before his burrowed form', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      setDoomHp(run, 2);
      const breaks = run.step([attack()]).playerShot!.impactTick;
      orbs(run, breaks - 1, breaks + SEEN.burrowedForm + 1);
      const rows = run.stepUntil((row) => row.engineTick === breaks + SEEN.burrowedForm + 1, 16);
      // The tick before the break, and from the tick of his form on. What fell due between is spent.
      expect(hitTicks(rows)).toEqual([breaks - 1, breaks + SEEN.burrowedForm, breaks + SEEN.burrowedForm + 1]);
      expect(rows.find((row) => row.phase === 'burrow')!.engineTick).toBe(breaks);
    });

    it('land nothing from the burrow clip after his beam, and as ever on the two ticks before it', () => {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      const fires = run.state().charge!.fireTick;
      run.stepUntil((row) => row.engineTick === fires - 2, 20);
      const clip = fires + SEEN.burrowAfterShieldBeam;
      orbs(run, fires, clip + SEEN.burrowedForm);
      const rows = run.stepUntil((row) => row.engineTick === clip + SEEN.burrowedForm, 16);
      expect(hitTicks(rows)).toEqual([fires, fires + 1, clip + SEEN.burrowedForm]);
    });
  });

  describe('a larva reaching him as the shield ends (BL; RSP)', () => {
    const inGrace = (run: DoomRun, tick: number) => {
      const grace = Reflect.get(run.encounter, 'grace') as { from: number; until: number } | null;
      return grace !== null && tick >= grace.from && tick < grace.until;
    };

    it("stands on his centre through a broken shield's ticks, and is taken in as his burrowed form appears", () => {
      /** The shield shot down with a larva a step from his centre: what each larva there at the end did. */
      const held = (seed: number) => {
        const run = startDoomRun({ seed, mechanics: SAFE });
        toShield(run);
        // Demonbane arrows keep his beam from firing.
        const rows: DoomTraceRow[] = [run.step([attack()])];
        const own: number[] = [Reflect.get(run.encounter, 'realHp') as number];
        let armed = false;
        for (let tick = 0; tick < 120; tick++) {
          const last = rows[rows.length - 1]!;
          const row = run.step();
          rows.push(row);
          own.push(Reflect.get(run.encounter, 'realHp') as number);
          if (row.bossForm === 14709) break;
          const stepping = row.larvae.some((larva) => {
            const before = last.larvae.find((entry) => entry.id === larva.id);
            return before !== undefined && apart(larva.tile, CENTRE) === 1 && apart(before.tile, CENTRE) === 2;
          });
          // The next arrow breaks it, with that larva arriving around the break.
          if (!armed && row.phase === 'shield' && stepping) {
            setDoomHp(run, 2);
            armed = true;
          }
        }
        const formed = rows[rows.length - 1]!;
        if (formed.bossForm !== 14709 || !armed) return null;
        const broke = formed.engineTick - SEEN.burrowedForm;
        const index = rows.length - 1;
        const there = rows[index - 1]!.larvae.filter((larva) => apart(larva.tile, CENTRE) === 0);
        if (there.length !== 1) return null;
        const { id } = there[0]!;
        let first = index - 1;
        while (rows[first - 1]!.larvae.some((larva) => larva.id === id && apart(larva.tile, CENTRE) === 0)) first--;
        return { run, rows, own, formed, broke, id, arrived: rows[first]!.engineTick, index };
      };
      const found: NonNullable<ReturnType<typeof held>>[] = [];
      const waited = () => found.some(({ formed, arrived }) => formed.engineTick - arrived >= SEEN.burrowedForm - 1);
      for (let seed = 1; seed <= 20 && !(found.length >= 3 && waited()); seed++) {
        const entry = held(seed);
        if (entry !== null) found.push(entry);
      }
      expect(found.length).toBeGreaterThan(0);
      const stood: number[] = [];
      for (const { run, rows, own, formed, broke, id, arrived, index } of found) {
        // BL: three larvae, on his centre from the tick before the break, its own tick and the tick after it,
        // each standing there until his burrowed form: none was taken in the tick after it arrived.
        expect(arrived).toBeGreaterThanOrEqual(broke - 1);
        stood.push(formed.engineTick - arrived);
        // Gone on the tick of his burrowed form, with its hit on the player on that tick (BL: 3 of 3) and its
        // heal on his own health (BL: the three heals of 14, 17 and 18 against hits of 5, 8 and 9).
        const stacks = rows[index - 1]!.demonicCharge;
        // One for a larva of the shield, three for a giant that dropped before it.
        const count = formed.demonicCharge - stacks;
        expect([1, 3]).toContain(count);
        expect(formed.larvae.map((larva) => larva.id)).not.toContain(id);
        expect(formed.damage).toContainEqual({
          source: 'DoomLarvaLeak',
          damage: count + stacks,
          prayedCorrectly: null,
        });
        expect(formed.bossHp).toBe(own[index - 1]! + 10 * count + stacks);
        expect(inGrace(run, formed.engineTick)).toBe(false);
      }
      // Some stood there for most of the five ticks, where any other larva would have had one.
      expect(Math.max(...stood)).toBeGreaterThanOrEqual(SEEN.burrowedForm - 1);
    });

    it('after his beam goes on being taken in as he burrows, and its hit is not spared by the grace', () => {
      /** The shield left to its beam: the leaks from the burrow clip to the tick before his burrowed form. */
      const leaks = (seed: number) => {
        const run = startDoomRun({ seed, mechanics: SAFE });
        toShield(run);
        const out: { row: DoomTraceRow; stacks: number; giant: boolean }[] = [];
        let last: DoomTraceRow | null = null;
        for (let tick = 0; tick < 40; tick++) {
          const row = run.step();
          if (row.bossForm === 14709) break;
          const leak = row.damage.find((entry) => entry.source === 'DoomLarvaLeak');
          if (leak && last && inGrace(run, row.engineTick) && row.demonicCharge - last.demonicCharge !== 2) {
            out.push({ row, stacks: last.demonicCharge, giant: row.demonicCharge - last.demonicCharge === 3 });
          }
          last = row;
        }
        return out;
      };
      const found: ReturnType<typeof leaks> = [];
      for (let seed = 1; seed <= 40 && found.length < 3; seed++) found.push(...leaks(seed));
      // RSP: after his beam, 7 of 7 ticks with a leak between the burrow clip and his burrowed form hit the player.
      expect(found.length).toBeGreaterThan(0);
      for (const { row, stacks, giant } of found) {
        expect(row.phase).toBe('burrow');
        expect(row.damage).toEqual([
          { source: 'DoomLarvaLeak', damage: (giant ? 3 : 1) + stacks, prayedCorrectly: null },
        ]);
      }
    });
  });

  it('drops larvae of all three styles from one side, the first five ticks after it rises, then every 4 to 6', () => {
    const run = startDoomRun({ seed: 7, mechanics: SAFE });
    const shield = toShield(run);
    const rows = run.stepUntil((row) => row.phase !== 'shield', 18);
    // A giant dropped before the shield and still walking is not one of the shield's.
    const seen = new Set<string>(shield.larvae.map((larva) => larva.id));
    const drops: number[] = [];
    for (const row of rows) {
      for (const larva of row.larvae) {
        if (seen.has(larva.id)) continue;
        seen.add(larva.id);
        drops.push(row.engineTick);
        expect(['range', 'magic', 'melee']).toContain(larva.style);
      }
    }
    expect(drops[0]! - shield.engineTick).toBe(SEEN.shieldFirstLarva);
    for (let index = 1; index < drops.length; index++) {
      const gap = drops[index]! - drops[index - 1]!;
      expect(gap).toBeGreaterThanOrEqual(SEEN.shieldLarvaSpacing[0]);
      expect(gap).toBeLessThanOrEqual(SEEN.shieldLarvaSpacing[1]);
    }
  });

  it('drops them 6 to 12 tiles from him on the floor wherever he stands: off centre, on the side that has room', () => {
    // BL: in 3 of the 6 recorded shield phases with him off the arena's centre the larvae dropped on his eastern
    // side, each the mirror of a western spot that would have been off the floor; none dropped nearer than 6 tiles.
    const floor = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
    // His south-west tile for a centre 10 tiles west of the arena's, 10 east, 10 south, and in its south-west corner.
    const stands: Coordinate[] = [
      [19, 35],
      [39, 35],
      [29, 25],
      [20, 26],
    ];
    const across = new Map<string, number[]>(stands.map((stand) => [String(stand), []]));
    for (const stand of stands) {
      for (let seed = 1; seed <= 6; seed++) {
        // As `toShield`, with him moved as he appears; beside the player his attack turn is a tongue lash.
        const run = startDoomRun({ seed, mechanics: SAFE });
        toT0(run);
        run.boss()!.position = [...stand];
        const attacked = (row: DoomTraceRow) =>
          row.attacks.some((entry) => ['standard', 'rock', 'tongue'].includes(entry.name));
        run.stepUntil(attacked, 40);
        run.stepUntil(attacked, 40);
        setDoomHp(run, Math.floor(run.boss()!.vitals.maxHp * 0.7));
        const shield = run.stepUntil((row) => row.phase === 'shield', 60).at(-1)!;
        expect(shield.bossTile).toEqual(stand);
        const centre: Coordinate = [stand[0] + 2, stand[1] + 2];
        const before = new Set(shield.larvae.map((larva) => larva.id));
        const rows = run.stepUntil((row) => row.phase !== 'shield', 18);
        for (const row of rows)
          for (const larva of row.larvae) {
            if (before.has(larva.id)) continue;
            before.add(larva.id);
            const distance = apart(larva.tile, centre);
            expect(distance, `he at ${stand}, seed ${seed}, larva at ${larva.tile}`).toBeGreaterThanOrEqual(
              SEEN.shieldLarvaDistance[0],
            );
            expect(distance).toBeLessThanOrEqual(SEEN.shieldLarvaDistance[1]);
            expect(floor.has(tileKey(larva.tile[0], larva.tile[1]))).toBe(true);
            across.get(String(stand))!.push(larva.tile[0] - centre[0]);
          }
      }
    }
    // Against the west wall the western sides have no room: they come from his east, or from the north as ever,
    // a tile or two either side of him. Against the east wall, from his west and north as ever.
    const west = across.get('19,35')!;
    expect(Math.min(...west)).toBeGreaterThanOrEqual(-2);
    expect(Math.max(...west)).toBeGreaterThanOrEqual(SEEN.shieldLarvaDistance[0]);
    expect(Math.max(...across.get('39,35')!)).toBeLessThanOrEqual(2);
  });

  it('spaces its larvae 4, 5 or 6 ticks apart, each of the three in turn (BL: 50, 47 and 49 of 146 gaps)', () => {
    const gaps = new Set<number>();
    for (let seed = 1; seed <= 6; seed++) {
      const run = startDoomRun({ seed, mechanics: SAFE });
      const before = new Set(toShield(run).larvae.map((larva) => larva.id));
      const rows = run.stepUntil((row) => row.phase !== 'shield', 18);
      const firsts = new Map<string, number>();
      for (const row of rows)
        for (const larva of row.larvae)
          if (!before.has(larva.id) && !firsts.has(larva.id)) firsts.set(larva.id, row.engineTick);
      const drops = [...firsts.values()];
      for (let index = 1; index < drops.length; index++) gaps.add(drops[index]! - drops[index - 1]!);
    }
    expect([...gaps].sort()).toEqual([4, 5, 6]);
  });

  it('a larva killed beside him takes 100 off the shield', () => {
    // The shield damage, or null where the scenario did not come about. The boss-HP tool keeps the
    // shield whole and demonbane arrows keep his charge restarting until larvae drop; the bow then
    // waits, ready, for a ranged one to come within a tile of his edge.
    const killBeside = (seed: number): number | null => {
      const run = startDoomRun({ seed, mechanics: SAFE });
      toShield(run);
      for (let tick = 0; tick < 200 && run.state().phase === 'shield'; tick++) {
        const larvae = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-larva-') && npc.alive);
        const ranged = larvae.find(
          (npc) => doomLarvaState(npc)?.style === 'range' && apart(npc.position as Coordinate, CENTRE) <= 3,
        );
        if (ranged) {
          const before = run.boss()!.vitals.hp;
          run.step([attack({ id: ranged.id })]);
          const rows = run.stepUntil(() => !run.world.getNpc(ranged.id)?.alive, 10);
          if (rows.flatMap((row) => row.damage).some((entry) => entry.source === 'DoomLarvaLeak')) return null;
          // RSP: the blast the tick after the kill, and the shield's 100 the tick after that.
          run.step();
          const struck = run.step();
          return struck.phase === 'shield' ? before - run.boss()!.vitals.hp : null;
        }
        if (larvae.length === 0) setDoomHp(run, DOOM_SHIELD_HP);
        const idle = larvae.length === 0 && run.step().playerShot === null;
        if (larvae.length > 0) run.step();
        else if (idle) run.step([attack()]);
      }
      return null;
    };
    let found: number | null = null;
    for (let seed = 1; seed <= 40 && found === null; seed++) found = killBeside(seed);
    expect(found).toBeGreaterThanOrEqual(100);
  });
});

describe('a burn or poison pulse on him is not an attack (policy 35)', () => {
  it.each([
    ['burn', (run: DoomRun) => burn(run, 1), 5],
    ['poison', poisoned, 4],
  ] as const)('a %s pulse on the shield has no message and no sound, and takes its damage', (_label, lay, damage) => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    const charge = run.state().charge;
    lay(run);
    const row = run.step();
    expect(row.bossHitsplats).toEqual([damage]);
    expect(row.bossHp).toBe(DOOM_SHIELD_HP - damage);
    expect(row.messages).toEqual([]);
    expect(struckIn(run)).toBe(0);
    expect(run.state().charge).toEqual(charge);
  });

  it.each([
    ['burn', (run: DoomRun) => burn(run, 1)],
    ['poison', poisoned],
  ] as const)('a %s pulse leaves his burrowed charge running, where a hit restarts it', (_label, lay) => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toBurrow(run);
    const charge = run.state().charge!;
    run.step();
    lay(run);
    const pulse = run.step();
    expect(pulse.bossHitsplats.some((amount) => amount > 0)).toBe(true);
    // The cost of the broken shield may land on the same tick, with its own sound (policy 26).
    expect(run.state().charge).toEqual(charge);
    const hit = run
      .stepUntil(
        (row) => row.playerShot !== null,
        12,
        () => [attack()],
      )
      .at(-1)!;
    run.boss()!.burnStacks = [];
    delete run.boss()!.poison;
    run.stepUntil((row) => row.engineTick === hit.playerShot!.impactTick, 6);
    expect(run.state().charge).toMatchObject({ startTick: hit.playerShot!.impactTick });
  });

  it.each([
    ['burn', (run: DoomRun) => burn(run, 1)],
    ['poison', poisoned],
  ] as const)('a %s pulse in his own form sprays acid, without the sound of his being struck', (_label, lay) => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toT0(run);
    lay(run);
    const pulse = run.step();
    expect(pulse.bossHitsplats.some((amount) => amount > 0)).toBe(true);
    expect(struckIn(run)).toBe(0);
    expect(pulse.acid).toBe(0);
    expect(run.step().acid).toBeGreaterThan(0);
  });

  it("a recoil ring's hit is typeless too, and is a hit all the same: the shield resists it", () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    run.player.equipment = { ...run.player.equipment, ring: 2550 };
    const combat = Reflect.get(run.engine, 'combatSystem') as CombatSystem;
    combat.queueRecoil(run.world, new TickEvents(), run.boss()!, run.player, 60);
    const row = run.step();
    expect(row.bossHitsplats).toEqual([0]);
    expect(row.messages).toEqual([DOOM_MESSAGES.shieldResists]);
    expect(struckIn(run)).toBe(1);
  });
});

describe("a recoil ring's hit and the shield (policy 35)", () => {
  /** The ring answers a hit of 60 on the tick just run: 7 back at him, landing on the next. */
  function recoil(run: DoomRun): void {
    run.player.equipment = { ...run.player.equipment, ring: 2550 };
    (Reflect.get(run.engine, 'combatSystem') as CombatSystem).queueRecoil(
      run.world,
      new TickEvents(),
      run.boss()!,
      run.player,
      60,
    );
  }

  it('is not demonbane for a demonbane arrow launched on its tick, and the arrow still is', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    const shot = run.step([attack()]);
    expect(shot.playerShot?.target).toBe(BOSS);
    recoil(run);
    const resisted = run.step();
    expect(resisted.bossHitsplats).toEqual([0]);
    expect(resisted.bossHp).toBe(DOOM_SHIELD_HP);
    expect(resisted.messages).toEqual([DOOM_MESSAGES.shieldResists]);
    const landed = run.stepUntil((row) => row.engineTick === shot.playerShot!.impactTick, 6).at(-1)!;
    expect(landed.bossHitsplats[0]).toBeGreaterThan(0);
    expect(landed.bossHp).toBe(DOOM_SHIELD_HP - landed.bossHitsplats[0]!);
    expect(landed.charge?.startTick).toBe(landed.engineTick);
  });

  it('does not harm the shield when taken before his shielded form, as an attack launched then does', () => {
    const up = toShield(startDoomRun({ seed: 4, mechanics: QUIET })).engineTick;
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toT0(run);
    // As `toShield`, stopped a tick short of the form.
    const turn = (row: DoomTraceRow) => row.attacks.some((entry) => entry.name === 'standard' || entry.name === 'rock');
    run.stepUntil(turn, 40);
    run.stepUntil(turn, 40);
    setDoomHp(run, OWN_HP);
    expect(run.stepUntil((row) => row.engineTick === up - 1, 60).at(-1)!.phase).toBe('normal');
    recoil(run);
    const row = run.step();
    expect(row).toMatchObject({ engineTick: up, phase: 'shield', bossHp: DOOM_SHIELD_HP });
    expect(row.bossHitsplats).toEqual([0]);
    expect(row.messages).toEqual([DOOM_MESSAGES.shieldResists]);
  });
});

describe('a spell is demonbane or not by itself, whatever weapon is held (policy 9)', () => {
  /** Casts Undead Grasp by hand at `targetId`, taking a step to it first if need be: the row it goes on. */
  function grasp(run: DoomRun, targetId: string): DoomTraceRow {
    run.engine.applyAction({ type: 'manualCast', spellName: 'Undead Grasp', targetId });
    const row = run.stepUntil((entry) => entry.playerShot !== null, 6).at(-1)!;
    expect(row.playerShot!.target).toBe(targetId);
    return row;
  }

  it('Undead Grasp from an Emberlight is resisted by the shield, with its message, and restarts nothing', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    const charge = run.state().charge;
    run.step([equip(ITEM.emberlight)]);
    const cast = grasp(run, BOSS);
    const landed = run.stepUntil((row) => row.engineTick === cast.playerShot!.impactTick, 8).at(-1)!;
    expect(landed.bossHitsplats).toEqual([0]);
    expect(landed.bossHp).toBe(DOOM_SHIELD_HP);
    expect(landed.messages).toEqual([DOOM_MESSAGES.shieldResists]);
    expect(run.state().charge).toEqual(charge);
  });

  it('Superior Demonbane from a Purging staff harms it', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toShield(run);
    run.step([equip(ITEM.purgingStaff), attack()]);
    const landed = run.stepUntil((row) => row.bossHitsplats.length > 0, 12).at(-1)!;
    expect(landed.bossHp).toBeLessThan(DOOM_SHIELD_HP);
    expect(landed.messages).toEqual([]);
  });

  it.each([
    ['Undead Grasp from an Emberlight takes a point off a magic giant and leaves its own delay', ITEM.emberlight, 3, 5],
    ['Superior Demonbane from a Purging staff takes half of it and leaves none', ITEM.purgingStaff, 2, 1],
  ])('%s', (_label, weapon, left, delay) => {
    const { run, rows } = findRun(
      { mechanics: SAFE },
      (row) => row.larvae.some((larva) => larva.style === 'magic'),
      160,
    );
    const { id } = rows.at(-1)!.larvae.find((larva) => larva.style === 'magic')!;
    run.step([equip(weapon)]);
    let cast = weapon === ITEM.emberlight ? grasp(run, id) : run.step([attack({ id })]);
    for (let tick = 0; tick < 4 && cast.playerShot === null; tick++) cast = run.step();
    expect(run.engine.getPlayerNextAttackTick(run.player.id)).toBe(cast.engineTick + delay);
    // Nothing more is cast at it, so that the one hit shows.
    const [px, py] = run.player.position;
    run.step([walk(px, py)]);
    run.stepUntil((row) => row.engineTick >= cast.playerShot!.impactTick, 8);
    expect(run.world.getNpc(id)?.vitals.hp).toBe(left);
  });
});

describe("his forms' own stats and immunities (W-D)", () => {
  it("takes each form's, keeping his drained Defence and the poison laid on him", () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toT0(run);
    const boss = run.boss()!;
    const poison = () => applyNpcPoison({ target: boss, sourceId: run.player.id, severity: 20, tick: run.world.tick });
    const own = () => {
      // His immunity to thralls is judged as a hit lands, not from his stats.
      const { immuneToThralls: _, ...stats } = getMonsterFormulaStats(boss.npcTypeId!, 'Delve 8')!;
      expect(boss.formulaStats).toEqual(stats);
    };
    boss.debuffs = { ...boss.debuffs, defenceDrain: 20 };
    own();
    expect(boss.formulaStats).toMatchObject({ poisonResistance: 0, freezeResistance: 0 });
    // Laid before the shield, with a pulse due while it stands (immunity is judged as it is laid: policy 31).
    expect(poison()).toBe(true);

    toShield(run);
    expect(boss.npcTypeId).toBe(14708);
    own();
    expect(boss.formulaStats).toMatchObject({ poisonResistance: 100, freezeResistance: 0 });
    expect(boss.debuffs.defenceDrain).toBe(20);
    boss.poison = { ...boss.poison!, nextPulseTick: run.world.tick + 1 };
    expect(run.step().bossHitsplats).toEqual([4]);
    delete boss.poison;
    expect(poison()).toBe(false);

    toBurrow(run);
    expect(boss.npcTypeId).toBe(14709);
    own();
    expect(boss.formulaStats).toMatchObject({ poisonResistance: 0, freezeResistance: 100 });
    expect(boss.debuffs.defenceDrain).toBe(20);
    expect(poison()).toBe(true);

    toSurface(run);
    expect(boss.npcTypeId).toBe(14707);
    own();
    expect(boss.formulaStats).toMatchObject({ poisonResistance: 0, freezeResistance: 0 });
    expect(boss.debuffs.defenceDrain).toBe(20);
  });
});

describe("a thrall's hit (W-D: his shielded form is immune to thralls)", () => {
  /** Raises a greater ghost and sets it on him; returns the damage of each thrall hit since, by its tick. */
  function withThrall(run: DoomRun): () => { tick: number; damage: number }[] {
    castThrall(run, 'Resurrect Greater Ghost');
    return () =>
      run.engine
        .getDamageHistory()
        .filter((entry) => entry.via === 'thrall' && entry.targetId === BOSS)
        .map((entry) => ({ tick: entry.tick, damage: entry.effectiveDamage }));
  }

  it('is nothing to his shielded form, to the tick before his burrowed one, and hurts his others', () => {
    const run = startDoomRun({ seed: 4, mechanics: QUIET });
    toT0(run);
    const hits = withThrall(run);
    const forms = new Map<number, number | null>();
    const rows: DoomTraceRow[] = [];
    const go = (row: DoomTraceRow) => {
      rows.push(row);
      forms.set(row.engineTick, row.bossForm);
    };
    // A plain bow, which the shield resists: his beam ends it, and the thrall has a target throughout.
    go(run.step([equip(ITEM.twistedBow), attack()]));
    for (let tick = 0; tick < 12; tick++) go(run.step([attack()]));
    setDoomHp(run, Math.floor(run.boss()!.vitals.maxHp * 0.7));
    for (let tick = 0; tick < 60 && run.boss()!.npcTypeId !== 14709; tick++) go(run.step([attack()]));
    for (let tick = 0; tick < 12; tick++) go(run.step([attack()]));
    const inForm = (form: number) => hits().filter((hit) => forms.get(hit.tick) === form);
    const total = (list: { damage: number }[]) => list.reduce((sum, hit) => sum + hit.damage, 0);
    expect(inForm(14708).length).toBeGreaterThan(3);
    expect(total(inForm(14708))).toBe(0);
    expect(total(inForm(14707))).toBeGreaterThan(0);
    expect(total(inForm(14709))).toBeGreaterThan(0);
  });

  it("leaves the player's own hit of the same tick as it was", () => {
    let together = 0;
    // The bow and the thrall both strike every four ticks: one of four starts has them land on one tick.
    for (let wait = 0; wait < 4; wait++) {
      const run = startDoomRun({ seed: 4, mechanics: QUIET });
      toShield(run);
      const hits = withThrall(run);
      for (let tick = 0; tick < wait; tick++) run.step();
      for (let tick = 0; tick < 30; tick++) {
        const before = run.boss()!.vitals.hp;
        const row = run.step([attack()]);
        if (row.phase !== 'shield') break;
        expect(row.messages).not.toContain(DOOM_MESSAGES.shieldResists);
        const thrall = hits().filter((hit) => hit.tick === row.engineTick);
        if (thrall.length === 0 || row.bossHitsplats.length !== 2) continue;
        const arrow = Math.max(...row.bossHitsplats);
        expect(thrall.map((hit) => hit.damage)).toEqual([0]);
        expect(before - row.bossHp!).toBe(arrow);
        // The arrow is demonbane: it restarts the charge on this tick, as it does alone.
        expect(run.state().charge?.startTick).toBe(row.engineTick);
        if (arrow > 0) together += 1;
      }
    }
    expect(together).toBeGreaterThan(0);
  });

  it('is 0 on the shield in every tick it lasts, and otherwise what it rolled, a 0 included', () => {
    const ask = (run: DoomRun, target: NpcActor, damage: number) => {
      const landing = Reflect.get(run.encounter, 'landing');
      const result = run.encounter.getEngineRules().resolveTargetHitDamage!(
        { target, style: 'magic', attackKind: 'magic_fire', damage, accurate: true, launchTick: 1, via: 'thrall' },
        { tick: run.world.tick, player: run.player, world: run.world },
      );
      expect(Reflect.get(run.encounter, 'landing')).toBe(landing);
      return result;
    };
    const as = (damage: number) => ({ kind: 'damage', damage });
    const boss = (run: DoomRun) => run.boss()!;

    const fired = startDoomRun({ seed: 12, mechanics: QUIET });
    toT0(fired);
    expect([ask(fired, boss(fired), 3), ask(fired, boss(fired), 0)]).toEqual([as(3), as(0)]);
    toShield(fired);
    let shielded = 0;
    for (; boss(fired).npcTypeId === 14708; shielded++) {
      expect(ask(fired, boss(fired), 3)).toEqual(as(0));
      fired.step();
    }
    // The 17 ticks of the charge, and the 7 from his beam to his burrowed form.
    expect(shielded).toBe(17 + SEEN.burrowAfterShieldBeam + SEEN.burrowedForm);
    expect(ask(fired, boss(fired), 3)).toEqual(as(3));

    const broken = startDoomRun({ seed: 12, mechanics: QUIET });
    toShield(broken);
    setDoomHp(broken, 2);
    broken.stepUntil(
      (row) => row.phase === 'burrow',
      40,
      (last) => (last?.playerShot ? [] : [attack()]),
    );
    let after = 0;
    for (; boss(broken).npcTypeId === 14708; after++) {
      expect(ask(broken, boss(broken), 3)).toEqual(as(0));
      broken.step();
    }
    expect(after).toBeGreaterThan(2);
    toSurface(broken);
    broken.stepUntil((row) => row.earth > 0, 20);
    const node = broken.world.getNpcs().find((npc) => npc.id.startsWith('doom-earth-'))!;
    expect([ask(broken, node, 3), ask(broken, node, 0)]).toEqual([as(3), as(0)]);

    const charging = findRun(
      { mechanics: QUIET },
      (row) => row.charge?.kind === 'melee' && row.engineTick > row.charge.startTick,
      60,
    ).run;
    expect(ask(charging, boss(charging), 3)).toEqual(as(3));

    const { run, rows } = findRun({ mechanics: SAFE }, (row) => row.larvae.length > 0, 120);
    const larva = run.world.getNpc(rows.at(-1)!.larvae[0]!.id)!;
    expect([ask(run, larva, 3), ask(run, larva, 0)]).toEqual([as(3), as(0)]);
  });
});

describe('volatile earth and the earthen shield', () => {
  /** A run taken through the shield and the burrow to the tick the volatile earth appears. */
  const toEarth = (seed = 12): { run: DoomRun; surfaced: number; seen: number } => {
    const run = startDoomRun({ seed, mechanics: QUIET });
    const burrow = toSurface(run);
    const surfaced = burrow[burrow.length - 1]!.engineTick;
    const rows = run.stepUntil((row) => row.earth > 0, 20);
    return { run, surfaced, seen: rows[rows.length - 1]!.engineTick };
  };
  const shockwave = (rows: readonly DoomTraceRow[]) =>
    rows.flatMap((row) => row.damage).filter((entry) => entry.source === 'DoomShockwave');

  it('appears six ticks after he surfaces, after the attack he makes five ticks after it', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    const burrow = toSurface(run);
    const surfaced = burrow[burrow.length - 1]!.engineTick;
    const rows = run.stepUntil((row) => row.earth > 0, 20);
    const attackAt = rows.find((row) => row.attacks.some((entry) => entry.name !== 'rock-projectile'));
    expect(attackAt!.engineTick - surfaced).toBe(SEEN.attackAfterSurfacing);
    expect(rows[rows.length - 1]!.engineTick - surfaced).toBe(SEEN.earthAfterSurfacing);
    const nodes = rows[rows.length - 1]!.earth;
    expect(nodes).toBeGreaterThanOrEqual(SEEN.earthCount[0]);
    expect(nodes).toBeLessThanOrEqual(SEEN.earthCount[1]);
  });

  it('sends five waves two ticks apart from 21 ticks after it appears, each hitting a player in the open for 30 to 42', () => {
    const { run, seen } = toEarth();
    const after = run.stepUntil((row) => row.engineTick === seen + 34);
    const waves = after
      .filter((row) => row.attacks.some((entry) => entry.name === 'shockwave'))
      .map((row) => row.engineTick - seen);
    expect(waves).toEqual(
      Array.from({ length: SEEN.shockwaves }, (_, index) => SEEN.shockwaveAfterEarth + index * SEEN.shockwaveSpacing),
    );
    const hits = shockwave(after);
    expect(hits).toHaveLength(SEEN.shockwaves);
    for (const hit of hits) {
      expect(hit.damage).toBeGreaterThanOrEqual(30);
      expect(hit.damage).toBeLessThanOrEqual(42);
    }
    expect(run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'))).toEqual([]);
  });

  it('before the waves he attacks at most three more times, a Rock Throw among them, none in the six ticks before the first; after them, one tick after the last', () => {
    // Thirty fights, so some reach the waves' last turn still owing the throw.
    for (let seed = 12; seed <= 41; seed++) {
      const run = startDoomRun({ seed, mechanics: QUIET });
      const surfaced = toSurface(run).at(-1)!.engineTick;
      const seen = surfaced + SEEN.earthAfterSurfacing;
      const firstWave = seen + SEEN.shockwaveAfterEarth;
      const lastWave = firstWave + (SEEN.shockwaves - 1) * SEEN.shockwaveSpacing;
      const rows = run.stepUntil((row) => row.engineTick === lastWave + 1, 60);
      expect(rows.find((row) => row.earth > 0)?.engineTick, `seed ${seed}`).toBe(seen);
      const turns = rows.flatMap((row) =>
        row.attacks
          .filter((entry) => entry.name === 'standard' || entry.name === 'rock' || entry.name === 'tongue')
          .map((entry) => ({ name: entry.name, tick: row.engineTick })),
      );
      const before = turns.filter((entry) => entry.tick < firstWave);
      // His turns from surfacing: five ticks on, then every four; a Rock Throw takes three of them.
      expect(before[0]?.tick, `seed ${seed}`).toBe(surfaced + SEEN.attackAfterSurfacing);
      expect(
        before.every((entry) => firstWave - entry.tick > SEEN.quietBeforeWaves),
        `seed ${seed}`,
      ).toBe(true);
      expect(before.filter((entry) => entry.tick > seen).length, `seed ${seed}`).toBeLessThanOrEqual(3);
      // The throw is owed unless the player stands beside him, where he licks instead (none in the recordings).
      if (!before.some((entry) => entry.name === 'tongue')) {
        expect(
          before.some((entry) => entry.name === 'rock'),
          `seed ${seed}`,
        ).toBe(true);
      }
      // Nothing on the waves' own ticks; then one tick after the last.
      expect(
        turns.filter((entry) => entry.tick >= firstWave && entry.tick <= lastWave),
        `seed ${seed}`,
      ).toEqual([]);
      expect(turns.find((entry) => entry.tick > lastWave)?.tick, `seed ${seed}`).toBe(lastWave + 1);
    }
  });

  it('two nodes destroyed raise a shield at the second that walks to the first, and under it the waves do nothing', () => {
    const { run } = toEarth();
    const nodes = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'));
    const second = [...nodes].sort(
      (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
    )[0]!;
    const first = nodes.find((node) => apart(node.position, second.position) >= 6)!;
    const firstTile = [...first.position] as Coordinate;
    const secondTile = [...second.position] as Coordinate;
    run.step([attack({ id: first.id })]);
    run.stepUntil(() => !run.world.getNpc(first.id)?.alive, 12);
    run.step([attack({ id: second.id })]);
    const raised = run.stepUntil((row) => row.earthenShield !== null, 12);
    expect(raised[raised.length - 1]!.earthenShield).toEqual([secondTile[0] - 1, secondTile[1] - 1]);
    // J-2025-09-03; RSP: the rest stand on without an Attack option, die the tick after the shield rises and go
    // two ticks after that.
    const rest = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-') && npc.alive);
    expect(rest.length).toBeGreaterThan(0);
    expect(rest.every((npc) => npc.untargetable === true)).toBe(true);
    const restIds = new Set(rest.map((npc) => npc.id));
    // One tile a tick toward the first node.
    const before = run.step().earthenShield!;
    const dying = run.engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.animations)
      .filter((clip) => restIds.has(clip.actorId));
    expect(new Set(dying.map((clip) => clip.actorId))).toEqual(restIds);
    expect(new Set(dying.map((clip) => clip.clipId))).toEqual(new Set([DOOM_CLIPS.earthDeath]));
    const afterRow = run.step();
    const after = afterRow.earthenShield!;
    expect(afterRow.earth).toBe(rest.length);
    expect(run.step().earth).toBe(0);
    expect(apart(after, before)).toBeLessThanOrEqual(1);
    expect(apart(after, [firstTile[0] - 1, firstTile[1] - 1])).toBeLessThanOrEqual(
      apart(before, [firstTile[0] - 1, firstTile[1] - 1]),
    );
    const follow = (last: DoomTraceRow | null) => {
      const shield = last?.earthenShield ?? after;
      return [walk(shield[0] + 1, shield[1] + 1)];
    };
    const rows = run.stepUntil((row) => row.attacks.some((entry) => entry.name === 'shockwave'), 40, follow);
    expect(rows[rows.length - 2]!.earthenShield).not.toBeNull();
    expect(shockwave(rows)).toEqual([]);
  });

  describe('which node the shield rises on, and when (RSP; BL)', () => {
    const earthNodes = (run: DoomRun) =>
      run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-') && npc.alive);
    const shieldState = (run: DoomRun) =>
      Reflect.get(run.encounter, 'earthenShield') as { destination: Coordinate } | null;

    it('with a second node attacked before the first is destroyed, it rises the tick after the first hit, on the second', () => {
      // RSP-1164, RSP-3285: the shield the tick after the first node's hit, on the node the second attack was
      // still flying at (2 of 2). BL: the tick after the first hit in the 3 volleys shot this way.
      let tested = false;
      for (let seed = 12; seed <= 60 && !tested; seed++) {
        const { run } = toEarth(seed);
        const here = run.player.position;
        const inReach = earthNodes(run)
          .filter((node) => apart(node.position, here) <= 9)
          .sort((a, b) => apart(a.position, here) - apart(b.position, here));
        const first = inReach[0];
        const second = inReach[inReach.length - 1];
        if (!first || !second || first === second) continue;
        const secondTile = [...second.position] as Coordinate;
        const firstTile = [...first.position] as Coordinate;
        const one = run.step([attack({ id: first.id })]);
        const two = run.step([attack({ id: second.id })]);
        if (one.playerShot?.target !== first.id || two.playerShot?.target !== second.id) continue;
        // The second arrow is still in the air a tick after the first lands.
        if (two.playerShot.impactTick <= one.playerShot.impactTick + 1) continue;
        tested = true;
        const raised = run.stepUntil((row) => row.earthenShield !== null, 12);
        const row = raised[raised.length - 1]!;
        expect(row.engineTick).toBe(one.playerShot.impactTick + SEEN.earthenShieldAfterHit);
        expect(row.earthenShield).toEqual([secondTile[0] - 1, secondTile[1] - 1]);
        expect(shieldState(run)!.destination).toEqual(firstTile);
        // The second node stands yet, its Attack option gone with the rest; the arrow flying at it lands.
        expect(run.world.getNpc(second.id)).toMatchObject({ alive: true, untargetable: true });
        run.stepUntil((later) => later.engineTick === two.playerShot!.impactTick, 6);
        expect(run.world.getNpc(second.id)?.alive ?? false).toBe(false);
        // One shield a volley: the second node's end raises nothing more.
        expect(run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earthen-shield-'))).toHaveLength(1);
      }
      expect(tested).toBe(true);
    });

    it('goes by the order the nodes are attacked in, not the order their hits land in', () => {
      // A far node attacked first and a near one a tick later: the near one is destroyed first. The shield is the
      // second node attacked's all the same (BL: on the second node attacked, 18 of 18), and walks to the first.
      const floor = new Set(DOOM_FLOOR_TILES.map(([x, y]) => tileKey(x, y)));
      let tested = false;
      for (let seed = 12; seed <= 80 && !tested; seed++) {
        const { run } = toEarth(seed);
        const nodes = earthNodes(run);
        const taken = new Set(nodes.map((node) => tileKey(node.position[0], node.position[1])));
        const boss = run.boss()!.position;
        const underHim = ([x, y]: Coordinate) =>
          x >= boss[0] - 1 && x <= boss[0] + 5 && y >= boss[1] - 1 && y <= boss[1] + 5;
        // A tile within two of one node and nine or ten from another: the bow's flight differs by two ticks.
        let plan: { stand: Coordinate; near: (typeof nodes)[number]; far: (typeof nodes)[number] } | null = null;
        for (const near of nodes) {
          for (let dx = -2; dx <= 2 && !plan; dx++) {
            for (let dy = -2; dy <= 2 && !plan; dy++) {
              const stand: Coordinate = [near.position[0] + dx, near.position[1] + dy];
              if (!floor.has(tileKey(stand[0], stand[1])) || taken.has(tileKey(stand[0], stand[1]))) continue;
              if (underHim(stand) || apart(stand, run.player.position) > 5) continue;
              const far = nodes.find((node) => [9, 10].includes(apart(node.position, stand)));
              if (far) plan = { stand, near, far };
            }
          }
          if (plan) break;
        }
        if (!plan) continue;
        const { stand, near, far } = plan;
        const nearTile = [...near.position] as Coordinate;
        const farTile = [...far.position] as Coordinate;
        run.step([walk(stand[0], stand[1])]);
        for (let tick = 0; tick < 6; tick++) {
          if (run.player.position[0] === stand[0] && run.player.position[1] === stand[1]) break;
          run.step();
        }
        if (run.player.position[0] !== stand[0] || run.player.position[1] !== stand[1]) continue;
        const one = run.step([attack({ id: far.id })]);
        const two = run.step([attack({ id: near.id })]);
        if (one.playerShot?.target !== far.id || two.playerShot?.target !== near.id) continue;
        if (two.playerShot.impactTick >= one.playerShot.impactTick) continue;
        tested = true;
        const raised = run.stepUntil((row) => row.earthenShield !== null, 12);
        const row = raised[raised.length - 1]!;
        // The tick after the first hit to land, which is the near node's.
        expect(row.engineTick).toBe(two.playerShot.impactTick + SEEN.earthenShieldAfterHit);
        expect(row.earthenShield).toEqual([nearTile[0] - 1, nearTile[1] - 1]);
        expect(shieldState(run)!.destination).toEqual(farTile);
      }
      expect(tested).toBe(true);
    });

    it('two hits on one node count once: no shield rises (J-2026-05-06)', () => {
      const { run } = toEarth();
      const node = earthNodes(run).sort(
        (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
      )[0]!;
      const noted = () => (Reflect.get(run.encounter, 'earthAttacked') as Coordinate[]).length;
      run.step([attack({ id: node.id })]);
      run.stepUntil(() => noted() === 1, 12);
      // The same node again, by whatever means: it is still one node.
      (Reflect.get(run.encounter, 'noteEarthAttacked') as (tile: Coordinate) => void).call(run.encounter, [
        node.position[0],
        node.position[1],
      ]);
      expect(noted()).toBe(1);
      const rows = run.stepUntil(() => !run.world.getNpc(node.id)?.alive, 12);
      rows.push(run.step(), run.step());
      expect(rows.every((row) => row.earthenShield === null)).toBe(true);
    });
  });

  describe("the shield's cover (W-E; BL-D; RSP)", () => {
    const inside = (tile: Coordinate, shield: Coordinate | null) =>
      shield !== null &&
      tile[0] >= shield[0] &&
      tile[0] <= shield[0] + 2 &&
      tile[1] >= shield[1] &&
      tile[1] <= shield[1] + 2;
    /**
     * A shield raised to be walking as the first wave lands: the node furthest from the player's is shot at once,
     * the player's own `delay` ticks after the earth appears, and the player follows the shield until `until`.
     */
    const walking = (seed: number, delay: number, until: (seen: number) => number) => {
      const { run, seen } = toEarth(seed);
      const nodes = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'));
      const second = [...nodes].sort(
        (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
      )[0]!;
      const first = [...nodes].sort(
        (a, b) => apart(b.position, second.position) - apart(a.position, second.position),
      )[0]!;
      const firstTile = [...first.position] as Coordinate;
      run.step([attack({ id: first.id })]);
      run.stepUntil(() => !run.world.getNpc(first.id)?.alive, 20);
      if (run.engine.currentTick < seen + delay) run.stepUntil((row) => row.engineTick >= seen + delay, 30);
      run.step([attack({ id: second.id })]);
      const raised = run.stepUntil((row) => row.earthenShield !== null, 12);
      let last = raised[raised.length - 1]!;
      const rows = [last];
      while (last.engineTick < until(seen) && last.earthenShield) {
        last = run.step([walk(last.earthenShield[0] + 1, last.earthenShield[1] + 1)]);
        rows.push(last);
      }
      return { run, seen, rows, last, firstTile };
    };
    /** The first of the seeds whose shield is still walking, the player under it, two ticks before the first wave. */
    const scenario = () => {
      for (let seed = 12; seed <= 60; seed++) {
        for (const delay of [10, 12, 8, 14]) {
          const made = walking(seed, delay, (seen) => seen + SEEN.shockwaveAfterEarth - 2);
          const wave = made.seen + SEEN.shockwaveAfterEarth;
          if (made.last.engineTick !== wave - 2 || !inside(made.last.playerTile, made.last.earthenShield)) continue;
          // Still walking for three more ticks, along one line, with open floor two tiles behind the player.
          const shield = made.last.earthenShield!;
          const centre: Coordinate = [shield[0] + 1, shield[1] + 1];
          if (apart(centre, made.firstTile) < 4) continue;
          return { seed, delay, wave };
        }
      }
      throw new Error('no seed walks a shield through the first wave');
    };
    /** The shield's next step: diagonally first, then straight, toward the first node (W-E). */
    const stepOf = (row: DoomTraceRow, firstTile: Coordinate): Coordinate => {
      const shield = row.earthenShield!;
      return [Math.sign(firstTile[0] - (shield[0] + 1)), Math.sign(firstTile[1] - (shield[1] + 1))];
    };
    const glow = (run: DoomRun) => run.visuals().shieldGlow;

    it('holds for the tick after the player last began a tick under it: out of it for one tick, a wave does nothing', () => {
      const { seed, delay, wave } = scenario();
      const { run } = walking(seed, delay, () => wave - 2);
      expect(glow(run)).toBe(true);
      // The tick before the wave: begun under it and, standing still as it walks on, ended outside. The game
      // tints the player on it.
      const before = run.step();
      expect(before.earthenShield).not.toBeNull();
      expect(inside(before.playerTile, before.earthenShield)).toBe(false);
      expect(glow(run)).toBe(true);
      // The wave's tick: begun outside, and still outside. Covered all the same, with no tint.
      const landed = run.step();
      expect(landed.engineTick).toBe(wave);
      expect(landed.attacks.some((entry) => entry.name === 'shockwave')).toBe(true);
      expect(inside(landed.playerTile, landed.earthenShield)).toBe(false);
      expect(shockwave([landed])).toEqual([]);
      expect(glow(run)).toBe(false);
      // The cover is spent: the next wave, two ticks on, hits.
      run.step();
      expect(shockwave([run.step()])).toHaveLength(1);
    });

    it('is gone after two ticks out of it', () => {
      const { seed, delay, wave } = scenario();
      const { run } = walking(seed, delay, () => wave - 3);
      const left = run.step();
      expect(left.engineTick).toBe(wave - 2);
      expect(inside(left.playerTile, left.earthenShield)).toBe(false);
      expect(glow(run)).toBe(true);
      run.step();
      expect(glow(run)).toBe(false);
      const landed = run.step();
      expect(landed.engineTick).toBe(wave);
      expect(landed.earthenShield).not.toBeNull();
      expect(shockwave([landed])).toHaveLength(1);
    });

    it('does not reach a player who steps under it on the tick of the wave (BL-D: 4 of 4 hit)', () => {
      const { seed, delay, wave } = scenario();
      const { run, firstTile } = walking(seed, delay, () => wave - 3);
      // Left behind for a tick, then keeping pace a tile outside it.
      const left = run.step();
      const [dx, dy] = stepOf(left, firstTile);
      const waiting = run.step([walk(left.playerTile[0] + dx, left.playerTile[1] + dy)]);
      expect(waiting.engineTick).toBe(wave - 1);
      expect(inside(waiting.playerTile, waiting.earthenShield)).toBe(false);
      expect(glow(run)).toBe(false);
      const shield = waiting.earthenShield!;
      const landed = run.step([walk(shield[0] + 1, shield[1] + 1)]);
      expect(landed.engineTick).toBe(wave);
      expect(inside(landed.playerTile, landed.earthenShield)).toBe(true);
      expect(shockwave([landed])).toHaveLength(1);
      expect(glow(run)).toBe(false);
      // Under it now as the next tick begins: tinted, and covered from the next wave.
      run.step([walk(landed.earthenShield![0] + 1, landed.earthenShield![1] + 1)]);
      expect(glow(run)).toBe(true);
      const next = run.step([walk(landed.earthenShield![0] + 1, landed.earthenShield![1] + 1)]);
      expect(next.engineTick).toBe(wave + SEEN.shockwaveSpacing);
      expect(shockwave([next])).toEqual([]);
    });

    it('is not given on the tick the shield goes after arriving: stepping under it the tick before is too late', () => {
      // A shield that goes on a wave's tick, two ticks after it stops at the first node, and not on the last wave's.
      const timed = () => {
        // The second node is shot as soon as the first is down: every delay up to 18 ticks is over by then.
        const delay = 0;
        for (let seed = 12; seed <= 60; seed++) {
          const made = walking(seed, delay, (seen) => seen + 40);
          const first = made.seen + SEEN.shockwaveAfterEarth;
          const gone = made.last.engineTick;
          const waveIndex = (gone - first) / SEEN.shockwaveSpacing;
          if (made.last.earthenShield !== null) continue;
          if (!Number.isInteger(waveIndex) || waveIndex < 0 || waveIndex >= SEEN.shockwaves - 1) continue;
          return { seed, delay, gone };
        }
        throw new Error('no seed stops a shield two ticks before a wave');
      };
      const { seed, delay, gone } = timed();
      const { run, last, firstTile } = walking(seed, delay, () => gone - 4);
      // Wait two tiles out from where it will stop, then step under it on its last full tick.
      const blocked = new Set(run.visuals().rocks.map(([x, y]) => tileKey(x, y)));
      const spots: Coordinate[] = [];
      for (let dx = -2; dx <= 2; dx++)
        for (let dy = -2; dy <= 2; dy++)
          if (Math.max(Math.abs(dx), Math.abs(dy)) === 2) spots.push([firstTile[0] + dx, firstTile[1] + dy]);
      const spot = spots
        .filter(([x, y]) => !blocked.has(tileKey(x, y)))
        .sort((a, b) => apart(a, last.playerTile) - apart(b, last.playerTile))[0]!;
      let row = run.step([walk(spot[0], spot[1])]);
      while (row.engineTick < gone - 2) row = run.step();
      expect(row.playerTile).toEqual(spot);
      expect(inside(row.playerTile, row.earthenShield)).toBe(false);
      const under = run.step([walk(firstTile[0], firstTile[1])]);
      expect(under.engineTick).toBe(gone - 1);
      expect(inside(under.playerTile, under.earthenShield)).toBe(true);
      expect(glow(run)).toBe(false);
      const landed = run.step();
      expect(landed.engineTick).toBe(gone);
      expect(landed.earthenShield).toBeNull();
      expect(shockwave([landed])).toHaveLength(1);
      expect(glow(run)).toBe(false);
    });
  });

  it('a node is shot while the delay of a shot at the Doom runs, and once: the player holds fire on it', () => {
    const { run } = toEarth();
    const node = [...run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'))].sort(
      (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
    )[0]!;
    const doom = nextDoomShot(run);
    const rows = [run.step([attack({ id: node.id })])];
    for (let tick = 0; tick < 5; tick++) rows.push(run.step());
    // W-S: volatile earth "may be attacked on attack cooldown". Any hit takes a node, so one shot is all it gets.
    expect(shotsAt(rows, node.id)).toEqual([doom + 1]);
  });

  describe('a node already taken is not shot again (policy 21)', () => {
    const nodesOf = (run: DoomRun) => run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'));

    it('gone back to after another: one arrow each', () => {
      let checked = false;
      for (let seed = 12; seed <= 60 && !checked; seed++) {
        const { run } = toEarth(seed);
        const [far, near] = nodesOf(run)
          .filter((node) => apart(node.position, run.player.position) <= 9)
          .sort((a, b) => apart(b.position, run.player.position) - apart(a.position, run.player.position));
        if (!far || !near) continue;
        const one = run.step([attack({ id: far.id })]);
        const two = run.step([attack({ id: near.id })]);
        // The first arrow still flies as the player goes back to its node.
        if (one.playerShot?.target !== far.id || two.playerShot?.target !== near.id) continue;
        if (one.playerShot.impactTick <= two.engineTick + 1) continue;
        checked = true;
        const back = run.step([attack({ id: far.id })]);
        expect(back.playerShot).toBeNull();
        expect(run.player.attackTarget).toBe(far.id);
        run.stepUntil((row) => row.engineTick === one.playerShot!.impactTick, 6);
        expect(run.world.getNpc(far.id)?.alive ?? false).toBe(false);
      }
      expect(checked).toBe(true);
    });

    it('taken by the edge of a Blood Barrage at the one beside it; anything else is attacked as ever', () => {
      let checked = false;
      for (let seed = 12; seed <= 60 && !checked; seed++) {
        const { run } = toEarth(seed);
        const nodes = nodesOf(run);
        const pair = nodes
          .flatMap((node) => nodes.filter((other) => apart(node.position, other.position) === 1).map((o) => [node, o]))
          .find((both) => both.every((node) => [7, 8].includes(apart(node!.position, run.player.position))));
        const free = nodes.find(
          (node) =>
            pair?.every((other) => apart(node.position, other!.position) > 1) &&
            apart(node.position, run.player.position) <= 9,
        );
        if (!pair || !free) continue;
        checked = true;
        run.engine.setCombatSupplies({
          ...run.player.combatSupplies,
          spellbook: 'ancient',
          runePouch: { kind: 'divine', slots: [{ id: 560 }, { id: 565 }, { id: 566 }, null] },
        });
        run.engine.applyAction({ type: 'manualCast', spellName: 'Blood Barrage', targetId: pair[0]!.id });
        expect(run.step().playerShot?.target).toBe(pair[0]!.id);
        expect(run.step([attack({ id: pair[1]!.id })]).playerShot).toBeNull();
        expect(run.step([attack({ id: free.id })]).playerShot?.target).toBe(free.id);
      }
      expect(checked).toBe(true);
    });
  });

  it.each([
    // W-S: "demonbane attacks ... will not incur any attack delay": the delay of the shot at the Doom runs on.
    { bow: ITEM.scorchingBow, name: 'a demonbane bow adds no delay', from: 'doom' as const },
    // W-S: "Non-demonbane attacks incur the weapon's attack delay afterwards". BL: a Twisted bow at a node, then the
    // Doom 5 ticks on (3 of 3).
    { bow: ITEM.twistedBow, name: 'a plain bow adds its own delay', from: 'node' as const },
  ])('after a shot at a node, $name', ({ bow, from }) => {
    const delay = bowDelay(bow);
    const { run } = toEarth();
    run.step([equip(bow)]);
    for (let tick = 0; tick < 6; tick++) run.step();
    const node = [...run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'))].sort(
      (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
    )[0]!;
    const doom = nextDoomShot(run);
    const shot = run.step([attack({ id: node.id })]);
    expect(shot.playerShot?.target).toBe(node.id);
    expect(shot.engineTick).toBe(doom + 1);
    expect(nextDoomShot(run)).toBe((from === 'doom' ? doom : shot.engineTick) + delay);
  });

  it('the shield plays its death clip on its last tick, the tick after it stops at the first node', () => {
    const { run } = toEarth();
    const nodes = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'));
    const [first, second] = [...nodes].sort(
      (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
    );
    run.step([attack({ id: first!.id })]);
    run.stepUntil(() => !run.world.getNpc(first!.id)?.alive, 12);
    run.step([attack({ id: second!.id })]);
    run.stepUntil((row) => row.earthenShield !== null, 12);
    const shieldId = run.world.getNpcs().find((npc) => npc.id.startsWith('doom-earthen-shield-'))!.id;
    const deathClips = () =>
      run.engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap((event) => event.animations)
        .filter((clip) => clip.actorId === shieldId && clip.clipId === DOOM_CLIPS.shieldDeath).length;
    let clipTick: number | null = null;
    for (let tick = 0; tick < 30 && run.world.getNpc(shieldId); tick++) {
      const row = run.step();
      if (deathClips() > 0) {
        expect(clipTick).toBeNull();
        clipTick = row.engineTick;
      }
    }
    expect(clipTick).not.toBeNull();
    // Gone on the next tick.
    expect(run.engine.currentTick).toBe(clipTick! + 1);
  });

  it('the volatile earth left standing despawns with him: its clip on the tick he dies, gone two ticks later', () => {
    const { run } = toEarth();
    const standing = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-') && npc.alive);
    expect(standing.length).toBeGreaterThan(0);
    const ids = new Set(standing.map((npc) => npc.id));
    const killed = killDoom(run);
    const clips = run.engine
      .getLastTickEvents()
      .filter(isEncounterVisualEvent)
      .flatMap((event) => event.animations)
      .filter((clip) => ids.has(clip.actorId));
    expect(new Set(clips.map((clip) => clip.actorId))).toEqual(ids);
    expect(new Set(clips.map((clip) => clip.clipId))).toEqual(new Set([DOOM_CLIPS.earthDespawn]));
    expect(standing.every((npc) => npc.untargetable === true)).toBe(true);
    expect(run.step().earth).toBe(standing.length);
    expect(run.step().earth).toBe(0);
    expect(run.engine.currentTick).toBe(killed.engineTick + 2);
  });

  describe('no shield rises after the volley or his death (policy 32)', () => {
    /** The two nodes nearest the player, in reach. */
    const nearest = (run: DoomRun) =>
      run.world
        .getNpcs()
        .filter((npc) => npc.id.startsWith('doom-earth-'))
        .sort((a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position))
        .slice(0, 2);
    const shields = (rows: readonly DoomTraceRow[]) => rows.filter((row) => row.earthenShield !== null).length;

    it.each([
      ['the tick before the last wave', -1],
      ["the last wave's own tick", 0],
      ['the tick after it', 1],
    ])('with the second node hit on %s', (_label, offset) => {
      // The arrow's flight is not known beforehand: attack a tick later each time until it lands on the tick.
      for (let lead = 7; lead >= 1; lead--) {
        const { run, seen } = toEarth();
        const last = seen + SEEN.shockwaveAfterEarth + (SEEN.shockwaves - 1) * SEEN.shockwaveSpacing;
        const [first, second] = nearest(run);
        run.step([attack({ id: first!.id })]);
        run.stepUntil((row) => row.engineTick === last - lead - 1, 40);
        const shot = run.step([attack({ id: second!.id })]).playerShot;
        if (shot?.impactTick !== last + offset) continue;
        const rows = Array.from({ length: lead + 12 }, () => run.step());
        expect(run.world.getNpc(second!.id)?.alive ?? false).toBe(false);
        expect(shields(rows)).toBe(0);
        return;
      }
      throw new Error('No attack lands on the tick');
    });

    it('with the first node hit as he dies, and one already walking finishes its way (W-S)', () => {
      const dying = toEarth().run;
      const [first, second] = nearest(dying);
      const landing = dying.step([attack({ id: first!.id })]).playerShot!.impactTick;
      expect(dying.step([attack({ id: second!.id })]).playerShot?.target).toBe(second!.id);
      while (dying.world.tick < landing - 1) dying.step();
      const rows = [killDoom(dying), ...Array.from({ length: 6 }, () => dying.step())];
      expect(rows[0]!.engineTick).toBe(landing);
      expect(shields(rows)).toBe(0);

      const walking = toEarth().run;
      const nodes = walking.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'));
      const near = nearest(walking)[0]!;
      const far = nodes.find((node) => apart(node.position, near.position) >= 6)!;
      const [x, y] = far.position;
      walking.step([attack({ id: far.id })]);
      walking.stepUntil(() => !walking.world.getNpc(far.id)?.alive, 12);
      walking.step([attack({ id: near.id })]);
      // Killed with it three tiles from its end: the run goes on for eight ticks after him.
      walking.stepUntil((row) => row.earthenShield !== null && apart(row.earthenShield, [x - 1, y - 1]) === 3, 40);
      const after = [killDoom(walking), ...Array.from({ length: 6 }, () => walking.step())];
      expect(after.some((row) => String(row.earthenShield) === String([x - 1, y - 1]))).toBe(true);
      expect(after.at(-1)!.earthenShield).toBeNull();
    });
  });

  it("takes the player's max hit, for what heals by damage, whatever the roll (W-V, W-S)", () => {
    const heals = new Set<number>();
    for (let combat = 1; combat <= 8; combat++) {
      const { run } = toEarth();
      run.engine.setCombatSupplies({
        ...run.player.combatSupplies,
        spellbook: 'ancient',
        runePouch: { kind: 'divine', slots: [{ id: 560 }, { id: 565 }, { id: 566 }, null] },
      });
      // A few idle ticks apart, each run's cast takes other rolls of the same stream.
      for (let tick = 0; tick < combat; tick++) run.step([use(ITEM.anglerfish)]);
      const node = run.world
        .getNpcs()
        .filter((npc) => npc.id.startsWith('doom-earth-'))
        .sort((a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position))
        // Away from the others: a Barrage heals for each square's hit.
        .find((entry, _index, all) =>
          all.every((other) => other === entry || apart(other.position, entry.position) > 1),
        )!;
      run.player.vitals.hp = 20;
      run.player.stats.hitpoints.current = 20;
      run.engine.applyAction({ type: 'manualCast', spellName: 'Blood Barrage', targetId: node.id });
      let hp = 20;
      const cast = run.stepUntil((row) => {
        if (row.playerShot === null) hp = row.playerHp;
        return row.playerShot !== null;
      }, 10);
      heals.add(cast.at(-1)!.playerHp - hp);
    }
    // Blood Barrage's 29, a quarter of it.
    expect([...heals]).toEqual([7]);
  });

  it('one node destroyed raises nothing', () => {
    const { run } = toEarth();
    const node = run.world.getNpcs().find((npc) => npc.id.startsWith('doom-earth-'))!;
    run.step([attack({ id: node.id })]);
    const rows = run.stepUntil((row) => row.damage.some((entry) => entry.source === 'DoomShockwave'), 40);
    expect(rows.every((row) => row.earthenShield === null)).toBe(true);
  });
});

describe('acid blood', () => {
  it('is sprayed to one side as he is hit, and burns and envenoms whoever stands in it', () => {
    const run = startDoomRun({ seed: 8, mechanics: QUIET });
    toT0(run);
    run.step([attack()]);
    run.stepUntil((row) => row.acid >= 4, 60);
    const direction = run.state().acidDirection!;
    const acid = run.visuals().acid;
    // The tile just outside his edge on the delve's side has acid from his first hit on (RSP: every spray's first).
    const first = { north: [31, 40], east: [34, 37], south: [31, 34], west: [28, 37] }[direction];
    expect(acid).toContainEqual(first);
    // It falls to that side: nothing reaches behind his far edge.
    for (const [x, y] of acid) {
      if (direction === 'north') expect(y).toBeGreaterThanOrEqual(35);
      if (direction === 'south') expect(y).toBeLessThanOrEqual(39);
      if (direction === 'east') expect(x).toBeGreaterThanOrEqual(29);
      if (direction === 'west') expect(x).toBeLessThanOrEqual(33);
    }
    const outside = acid.find(([x, y]) => x < 29 || x > 33 || y < 35 || y > 39)!;
    expect(outside).toBeDefined();
    run.step([walk(outside[0], outside[1])]);
    const rows = run.stepUntil((row) => row.damage.some((entry) => entry.source === 'DoomAcidBlood'), 30);
    expect(rows[rows.length - 1]!.playerTile).toEqual(outside);
    expect(run.player.poisonState.poisonVarp).toBeGreaterThan(0);
  });
});
