import { describe, expect, it } from 'vitest';
import type { ActorId } from '../../../core/actors/types';
import { chebyshevDistance } from '../../../core/coordinates';
import type { GameEvent } from '../../../core/events/types';
import { isVerzikNylocas } from '../../../npcs/verzik/nylocas';
import type { Coordinate } from '../../../types/simulation';
import { PrayerType } from '../../../types/simulation';
import { RAID_SCALE_KEY } from '../../raidScale';
import {
  VERZIK_PHASE_THREE_ID,
  VERZIK_PHASE_THREE_SPOTS,
  VERZIK_TORNADO_NPC_ID,
  VERZIK_WEB_ANCHOR,
  VERZIK_WEB_NPC_ID,
  verzikTornadoId,
} from '../constants';
import { SPECIALS } from '../hazards';
import { VERZIK_P3_SPECIALS_KEY, VERZIK_TARGETS_USER_KEY } from '../VerzikEncounter';
import {
  TEAM_GREEN_BALLS,
  TEAM_MELEES,
  TEAM_NYLOCAS_BLASTS,
  TEAM_PROJECTILE_BASICS,
  TEAM_TANK_SWITCHES,
  TEAM_YELLOW_POOLS,
} from './fixtures/verzikTeamCapture';
import {
  EVERYONE,
  FOUR,
  installRoomForEachTest,
  ONE,
  Team,
  type TeamOptions,
  THREE,
  TWO,
  USER,
} from './verzikTeamHelpers';

/** Phase 3 with simulated partners. What one player meets is pinned by `VerzikEncounter.test.ts`. */

installRoomForEachTest();

const HER = VERZIK_PHASE_THREE_ID;
/** Out of reach of her on her spawn tile, [29..35, 23..29], and of each other. */
const FAR: readonly Coordinate[] = [
  [20, 17],
  [44, 17],
  [44, 32],
  [20, 32],
  [32, 16],
];
const SIZES = [1, 2, 3, 4, 5];
const pick = (index: number, count: number) => (index + 0.5) / count;
const NO_SPECIALS = { [VERZIK_P3_SPECIALS_KEY]: false };

/** Past her opening, held still where she is, with her tank picked. */
function phaseThree(size: number, options: TeamOptions = {}): Team {
  const team = new Team(size, options);
  team.putAll(FAR);
  team.to(5);
  team.hold();
  return team.step();
}
function setTank(team: Team, id: ActorId): void {
  team.encounter['tank'] = id;
  team.encounter['tankMissedTicks'] = 0;
}
/** Her next turn is a basic, and not her first. */
function basic(team: Team): Team {
  team.bossThree.combat.nextActionTick = team.tick + 1;
  team.encounter['basics'] = 0;
  team.step().hold();
  return team;
}
/** Her next turn is `special`. */
function special(team: Team, name: (typeof SPECIALS)[number]): Team {
  team.bossThree.combat.nextActionTick = team.tick + 1;
  team.encounter['basics'] = 4;
  team.encounter['nextSpecial'] = SPECIALS.indexOf(name);
  return team;
}
const shotsOf = (team: Team, spotAnimId: number, events: readonly GameEvent[] = team.lastEvents) =>
  team.cues(events).flatMap((cue) => cue.projectiles.filter((shot) => shot.spotAnimId === spotAnimId));
const aimedAt = (shots: ReturnType<typeof shotsOf>) =>
  shots.map(({ target }) => (target.kind === 'actor' ? target.actorId : target.position));
const landed = (team: Team) =>
  team.lastEvents.flatMap((event) =>
    event.type === 'hit_applied' && team.ids.includes((event as { targetId?: string }).targetId ?? '')
      ? [(event as unknown as { targetId: ActorId }).targetId]
      : [],
  );

describe('her tank', () => {
  it.each([2, 3, 4, 5])('is nobody until her first turn, and then any of %i', (size) => {
    const first = new Map<ActorId, number>();
    for (let seed = 1; seed <= 40 * size; seed++) {
      const team = new Team(size, { seed });
      team.putAll(FAR);
      team.to(5);
      expect(team.bossThree.combat.targetId).toBeNull();
      expect(team.bossThree.position).toEqual([29, 23]);
      team.step();
      const tank = team.bossThree.combat.targetId ?? '';
      first.set(tank, (first.get(tank) ?? 0) + 1);
    }
    for (const id of EVERYONE.slice(0, size)) {
      expect(first.get(id)).toBeGreaterThan(22);
      expect(first.get(id)).toBeLessThan(62);
    }
  });

  it.each(TEAM_TANK_SWITCHES)('changes from $oldTank to $newTank as recorded', (recorded) => {
    const names = Object.keys(recorded.candidates);
    const idOf = (name: string) => EVERYONE[names.indexOf(name)];
    const others = names.filter((name) => name !== recorded.oldTank);
    const team = phaseThree(names.length, { roll: () => pick(others.indexOf(recorded.newTank), others.length) });
    for (const name of names) team.put(idOf(name), recorded.candidates[name]);
    setTank(team, idOf(recorded.oldTank));
    for (const { her, oldTank, target, tick } of recorded.trace) {
      team.bossThree.position = [...her];
      team.put(idOf(recorded.oldTank), oldTank);
      team.step();
      expect(team.bossThree.combat.targetId, `tick ${tick}`).toBe(idOf(target));
    }
  });

  it('is kept by one touch within ten ticks, but not from under her', () => {
    const team = phaseThree(3);
    setTank(team, ONE);
    team.put(ONE, [36, 26]);
    team.step();
    team.put(ONE, FAR[1]);
    team.step(9);
    team.put(ONE, [36, 26]);
    team.step();
    expect(team.bossThree.combat.targetId).toBe(ONE);
    // Diagonally adjacent and under her are both out of her reach.
    team.put(ONE, [36, 30]);
    team.step(5);
    team.put(ONE, [32, 26]);
    team.step(5);
    expect(team.bossThree.combat.targetId).toBe(ONE);
    team.step();
    expect(team.bossThree.combat.targetId).not.toBe(ONE);
  });

  it.each<[string, { tank: Coordinate; inHerWay: Coordinate; to: Coordinate; webs?: boolean }]>([
    ['straight after her tank', { tank: [44, 23], inHerWay: [36, 26], to: [30, 23] }],
    ['diagonally after her tank', { tank: [44, 32], inHerWay: [36, 30], to: [30, 24] }],
    ['off her tank', { tank: [32, 26], inHerWay: [32, 22], to: [29, 22] }],
    ['to the web anchor', { tank: [44, 26], inHerWay: [32, 22], to: [29, 22], webs: true }],
  ])('steps %s as if nobody else were there, and onto them without a push', (_, { tank, inHerWay, to, webs }) => {
    for (const other of [FAR[0], inHerWay]) {
      const team = phaseThree(2, { roll: () => 0.1 });
      setTank(team, USER);
      team.put(USER, tank);
      team.put(ONE, other);
      if (webs) special(team, 'webs');
      team.bossThree.combat.attackRange = 1;
      team.step();
      expect(team.bossThree.position).toEqual(to);
      expect(team.actor(ONE).position).toEqual(other);
    }
  });

  it('is let go two ticks after dying, for one of the living', () => {
    const team = phaseThree(4);
    setTank(team, TWO);
    team.killNextTick(TWO);
    team.step();
    expect(team.actor(TWO).alive).toBe(false);
    expect(team.bossThree.combat.targetId).toBe(TWO);
    team.step();
    expect(team.bossThree.combat.targetId).toBe(TWO);
    team.step();
    expect([USER, ONE, THREE]).toContain(team.bossThree.combat.targetId);
  });

  it('is the same after webs and yellows, however far they went', () => {
    for (const name of ['webs', 'yellows'] as const) {
      const team = phaseThree(3);
      setTank(team, TWO);
      if (name === 'webs') team.bossThree.position = [...VERZIK_WEB_ANCHOR];
      special(team, name).step(name === 'webs' ? 32 : 15);
      expect(team.encounter[name === 'webs' ? 'webSpins' : 'nextSpecial']).toBe(name === 'webs' ? 1 : 3);
      team.step(3);
      expect(team.bossThree.combat.targetId, name).toBe(TWO);
    }
  });

  it('is the same after yellows that start with nine ticks of the ten gone', () => {
    const team = phaseThree(3);
    setTank(team, ONE);
    team.step().hold();
    team.encounter['tankMissedTicks'] = 9;
    special(team, 'yellows').step();
    expect(team.encounter['yellow']).not.toBeNull();
    team.step(20);
    expect(team.bossThree.combat.targetId).toBe(ONE);
  });

  it('stays the last one standing, out of reach or not', () => {
    const team = phaseThree(2);
    setTank(team, ONE);
    team.killNextTick(ONE);
    team.step(3);
    expect(team.bossThree.combat.targetId).toBe(USER);
    team.step(30);
    expect(team.bossThree.combat.targetId).toBe(USER);
  });
});

describe('her tank with “Verzik always targets you” on, as it is by default', () => {
  const ON = { [VERZIK_TARGETS_USER_KEY]: undefined };

  it.each([
    'phase-three',
    'webs',
    'enrage',
  ])('is the user from the first, and however far they stay, from %s', (start) => {
    for (const seed of [1, 2, 3]) {
      const team = new Team(4, { start, seed, mechanics: { ...ON, ...NO_SPECIALS } });
      const targets = new Set<ActorId | null>();
      let missed = 0;
      for (let tick = 0; tick < 90; tick++) {
        team.putAll([[20, 34], ...FAR.slice(1, 4)]);
        team.step();
        targets.add(team.bossThree.combat.targetId);
        missed = Math.max(missed, team.encounter['tankMissedTicks']);
      }
      expect([...targets].filter((id) => id !== null)).toEqual([USER]);
      expect(missed).toBe(0);
    }
  });

  it('is up to her again once the user has died', () => {
    const team = phaseThree(3, { mechanics: ON });
    expect(team.bossThree.combat.targetId).toBe(USER);
    // Their death ends a run, so nothing but this shows it.
    team.actor(USER).alive = false;
    const ctx = { tick: team.tick + 3, world: team.world, party: [], rollCombat: () => 0 } as never;
    team.encounter['players'].noteDeaths(team.world, team.tick);
    const party = [ONE, TWO].map((id) => ({ id, actor: team.actor(id), position: team.tileOf(id) }));
    const next = team.encounter['updateTank']({ ...(ctx as object), party } as never, {});
    expect([ONE, TWO]).toContain(next);
  });

  it('changes at once when switched, and then keeps to the ten ticks', () => {
    const team = phaseThree(3);
    setTank(team, TWO);
    const set = (on: boolean) => {
      team.engine.setMechanicsConfig({ ...team.engine.getMechanicsConfig(), [VERZIK_TARGETS_USER_KEY]: on });
    };
    team.step().hold();
    expect(team.bossThree.combat.targetId).toBe(TWO);
    set(true);
    team.step();
    expect(team.bossThree.combat.targetId).toBe(USER);
    team.step(12);
    expect(team.bossThree.combat.targetId).toBe(USER);
    set(false);
    team.step(10);
    expect(team.bossThree.combat.targetId).toBe(USER);
    team.step();
    expect([ONE, TWO]).toContain(team.bossThree.combat.targetId);
  });
});

describe('a basic', () => {
  it.each(TEAM_PROJECTILE_BASICS)('flies at everyone on their own time, as recorded: %j', ({
    style,
    her,
    players,
    endCycle,
  }) => {
    const names = Object.keys(players);
    const team = phaseThree(names.length, { roll: () => 0.5, mechanics: NO_SPECIALS });
    team.putAll(names.map((name) => players[name]));
    team.bossThree.position = [...her];
    team.bossThree.combat.lastAttackTick = null;
    team.encounter['previousProjectileStyle'] = style;
    basic(team);
    const shots = shotsOf(team, VERZIK_PHASE_THREE_SPOTS[style]);
    expect(new Map(shots.map((shot, index) => [aimedAt(shots)[index], shot.endDelayCycles]))).toEqual(
      new Map(names.map((name, index) => [EVERYONE[index], endCycle[name]])),
    );
    expect(team.lastEvents.filter(({ type }) => type === 'attack_started')).toHaveLength(1);
    const hitAt = new Map(shots.map((shot, index) => [aimedAt(shots)[index], Math.ceil(shot.endDelayCycles / 30)]));
    for (let after = 1; after <= 6; after++) {
      team.step();
      const due = [...hitAt].filter(([, ticks]) => ticks === after).map(([id]) => id);
      expect(landed(team).sort()).toEqual(due.sort());
    }
  });

  it.each(TEAM_MELEES)('of melee hits everyone at her side, as recorded: %j', ({ her, tank, players, hit }) => {
    const names = Object.keys(players);
    const team = phaseThree(names.length, { roll: () => 0, mechanics: NO_SPECIALS });
    team.putAll(names.map((name) => players[name]));
    team.bossThree.position = [...her];
    team.bossThree.combat.lastAttackTick = 1;
    setTank(team, EVERYONE[names.indexOf(tank)]);
    basic(team);
    expect(team.clips(HER).at(-1)).toEqual([team.tick, 'melee']);
    team.step();
    expect(landed(team)).toEqual([]);
    team.step();
    expect(landed(team).sort()).toEqual(hit.map((name) => EVERYONE[names.indexOf(name)]).sort());
    expect(team.said("I'm PKing my team!")).toEqual([EVERYONE[names.indexOf(tank)]]);
  });

  it('is never a melee while only someone other than her tank is beside her', () => {
    for (const roll of [0, 0.1, 0.16]) {
      const team = phaseThree(3, { roll: () => roll, mechanics: NO_SPECIALS });
      team.bossThree.combat.lastAttackTick = 1;
      team.put(ONE, [36, 26]);
      setTank(team, TWO);
      basic(team);
      expect(team.clips(HER).at(-1)?.[1]).not.toBe('melee');
      expect(aimedAt(shotsOf(team, VERZIK_PHASE_THREE_SPOTS.magic))).toHaveLength(3);
    }
  });

  it('meets each one’s own prayer, and rolls each one’s own damage', () => {
    const damage = new Map<ActorId, Set<number>>(EVERYONE.map((id) => [id, new Set()]));
    const team = phaseThree(5, { mechanics: NO_SPECIALS });
    team.encounter['previousProjectileStyle'] = 'magic';
    for (let i = 0; i < 60; i++) {
      team.actor(ONE).activePrayer = PrayerType.ProtectMagic;
      team.actor(TWO).activePrayer = PrayerType.ProtectRange;
      basic(team).step(6);
    }
    for (const { targetId, effectiveDamage, attackType } of team.engine.getDamageHistory()) {
      if (attackType === 'magic') damage.get(targetId)?.add(effectiveDamage);
    }
    const most = (id: ActorId) => Math.max(...(damage.get(id) ?? []));
    expect(most(ONE)).toBeLessThanOrEqual(16);
    for (const id of [USER, TWO, THREE, FOUR]) expect(most(id)).toBeGreaterThan(20);
    expect(damage.get(THREE)).not.toEqual(damage.get(FOUR));
  });

  it.each(['melee', 'projectile'])('of %s rolls for partners on their own streams, not the user’s', (kind) => {
    const drawn = SIZES.map((size) => {
      let draws = 0;
      const roll = () => {
        draws++;
        return kind === 'melee' ? 0 : 0.9;
      };
      const team = phaseThree(size, { roll, mechanics: NO_SPECIALS });
      team.putAll([
        [36, 26],
        [36, 27],
        [36, 25],
        [28, 26],
        [28, 27],
      ]);
      setTank(team, USER);
      team.bossThree.combat.lastAttackTick = 1;
      draws = 0;
      basic(team);
      expect(team.clips(HER).at(-1)?.[1] === 'melee').toBe(kind === 'melee');
      return draws;
    });
    expect(new Set(drawn).size).toBe(1);
  });

  it('goes at a dead player for one more tick and never hits them, in flight or not', () => {
    const team = phaseThree(3, { mechanics: NO_SPECIALS });
    basic(team);
    team.killNextTick(ONE);
    team.step();
    const applied = team.events.length;
    const recipients = () => {
      const shots = [
        ...shotsOf(team, VERZIK_PHASE_THREE_SPOTS.magic),
        ...shotsOf(team, VERZIK_PHASE_THREE_SPOTS.range),
      ];
      return aimedAt(shots).sort();
    };
    basic(team);
    expect(recipients()).toEqual([ONE, TWO, USER].sort());
    basic(team);
    expect(recipients()).toEqual([TWO, USER].sort());
    team.step(8);
    const struck = team.events
      .slice(applied)
      .filter((event) => event.type === 'hit_applied' && (event as { targetId?: string }).targetId === ONE);
    expect(struck).toEqual([]);
  });
});

describe('webs', () => {
  function spin(size: number, options: TeamOptions = {}): Team {
    const team = phaseThree(size, options);
    team.bossThree.position = [...VERZIK_WEB_ANCHOR];
    special(team, 'webs').step(2);
    expect(team.clips(HER).at(-1)).toEqual([team.tick, 'web']);
    return team;
  }

  it.each([2, 3, 4, 5])('are three a volley, each around one of %i drawn afresh, whom she turned to first', (size) => {
    const counts = new Map<ActorId, number>();
    for (let seed = 1; seed <= 6; seed++) {
      const team = spin(size, { seed });
      const start = team.tick;
      let turnedTo: number | null = null;
      team.to(start + 30, () => {
        turnedTo = team.bossThree.facing;
      });
      for (let tick = start + 4; tick <= start + 30; tick++) {
        const volley = team.cues().filter((cue) => cue.tick === tick);
        const tiles = aimedAt(volley.flatMap(({ projectiles }) => projectiles)) as Coordinate[];
        expect(tiles).toHaveLength(3);
        const around = team.ids.filter((id) =>
          tiles.every(([x, y]) => {
            const [px, py] = team.tileOf(id);
            return x >= px - 3 && x <= px + 2 && y >= py - 3 && y <= py + 2;
          }),
        );
        expect(around).toHaveLength(1);
        counts.set(around[0], (counts.get(around[0]) ?? 0) + 1);
      }
      expect(turnedTo).not.toBeNull();
    }
    for (const id of EVERYONE.slice(0, size)) {
      expect(counts.get(id)).toBeGreaterThan(80 / size);
      expect(counts.get(id)).toBeLessThan(270 / size);
    }
  });

  it('turns to whoever the next volley is for', () => {
    const team = spin(4);
    team.step(3);
    for (let i = 0; i < 26; i++) {
      const target = team.encounter['webTarget'] ?? '';
      const facing = team.bossThree.facing;
      const [x, y] = team.tileOf(target);
      const bearing = ((Math.atan2(32 - x, 24 - y) * 1024) / Math.PI + 2048) % 2048;
      const off = Math.abs(facing - bearing);
      expect(Math.min(off, 2048 - off)).toBeLessThanOrEqual(256);
      team.step();
      const tiles = aimedAt(shotsOf(team, VERZIK_PHASE_THREE_SPOTS.web)) as Coordinate[];
      for (const tile of tiles) expect(chebyshevDistance(tile, [x, y])).toBeLessThanOrEqual(3);
    }
  });

  it('push everyone out from under her as they start', () => {
    const team = phaseThree(4);
    team.bossThree.position = [...VERZIK_WEB_ANCHOR];
    team.putAll([
      [30, 24],
      [32, 27],
      [35, 24],
      [28, 24],
    ]);
    special(team, 'webs').step(2);
    expect(team.ids.map((id) => team.tileOf(id))).toEqual([
      [28, 24],
      [32, 28],
      [36, 24],
      [28, 24],
    ]);
  });

  /** A web that lands on `tile` next tick. */
  function drop(team: Team, tile: Coordinate): void {
    team.encounter['webFlights'].push({ tile, landTick: team.tick + 1 });
  }
  const webs = (team: Team) => team.world.getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_WEB_NPC_ID);
  const boundUntil = (team: Team) => team.ids.map((id) => team.encounter['players'].of(id).boundWeb !== null);

  it('bind everyone who stands on one, and snap on each for their own', () => {
    const team = phaseThree(4, { equipment: { 2: { boots: 29806 } } });
    const tile: Coordinate = [24, 18];
    team.putAll([tile, tile, [40, 18], [42, 30]]);
    drop(team, tile);
    drop(team, [40, 18]);
    team.step();
    expect(boundUntil(team)).toEqual([true, true, true, false]);
    expect(team.said('I was stuck in a web!').sort()).toEqual([USER, ONE, TWO].sort());
    team.step(14);
    expect(boundUntil(team)).toEqual([false, false, false, false]);
    const snapped = team.hits('Verzik webs');
    // The third wears Aranea boots, which speak to the user's chat only when they are the user's.
    expect(snapped.map(({ targetId }) => targetId)).toEqual([USER, ONE]);
    expect(snapped[0].baseDamage).not.toBe(snapped[1].baseDamage);
    expect(team.chat().filter((line) => line.includes('Aranea'))).toEqual([]);
  });

  it('let everyone on one go as it breaks, and nobody on another', () => {
    const team = phaseThree(3);
    const shared: Coordinate = [24, 18];
    team.putAll([shared, shared, [40, 18]]);
    drop(team, shared);
    drop(team, [40, 18]);
    team.step();
    const [first] = webs(team);
    team.engine['applyNpcImpact']({
      attackerId: HER,
      targetId: first.id,
      attackKind: 'typeless',
      style: 'typeless',
      rolledDamage: 99,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
    team.step(2);
    expect(boundUntil(team)).toEqual([false, false, true]);
    team.step(14);
    expect(team.victims('Verzik webs')).toEqual([TWO]);
  });
});

describe('yellow pools', () => {
  it.each(
    TEAM_YELLOW_POOLS,
  )('are $pools with $alive alive and deaths $ticksSinceLethalHit ticks before', (recorded) => {
    const { alive, ticksSinceLethalHit, pools } = recorded;
    const size = alive + ticksSinceLethalHit.length;
    const team = phaseThree(size);
    const cast = team.tick + 12;
    const deaths = ticksSinceLethalHit.map((ago, index) => ({ tick: cast - ago, id: team.ids[alive + index] }));
    team.to(cast, (tick) => {
      for (const death of deaths) if (death.tick === tick) team.killNextTick(death.id);
      if (tick === cast) special(team, 'yellows');
    });
    const tiles = team.encounter['yellow']?.tiles ?? [];
    expect(tiles).toHaveLength(pools);
    expect(new Set(tiles.map(String)).size).toBe(pools);
    expect(aimedAt(shotsOf(team, VERZIK_PHASE_THREE_SPOTS.yellow))).toHaveLength(pools);
    for (const id of team.ids.slice(0, alive)) {
      for (const tile of tiles) expect(chebyshevDistance(tile, team.tileOf(id))).toBeGreaterThanOrEqual(2);
    }
  });

  it('are none for someone nine ticks dead', () => {
    const team = phaseThree(3);
    team.killNextTick(ONE);
    team.step(9);
    special(team, 'yellows').step();
    expect(team.encounter['yellow']?.tiles).toHaveLength(2);
  });

  it('cover whoever is alone on any of them, and nobody who shares one', () => {
    const team = phaseThree(5, { mechanics: { infiniteHealth: true } });
    special(team, 'yellows').step();
    const [a, b, c] = team.encounter['yellow']?.tiles ?? [];
    team.step(13);
    // The user is on a pool that was somebody else's, two share one, one is alone and one is on the bare floor.
    team.putAll([c, a, b, b, [32, 16]]);
    team.step();
    const hurt = team.hits('Verzik power blast');
    expect(hurt.map(({ targetId }) => targetId)).toEqual([TWO, THREE, FOUR]);
    for (const { baseDamage } of hurt) {
      expect(baseDamage).toBeGreaterThanOrEqual(50);
      expect(baseDamage).toBeLessThanOrEqual(80);
    }
    const graphics = team.cues(team.lastEvents).flatMap((cue) => cue.graphics);
    const covered = graphics.filter(({ spotAnimId }) => spotAnimId === VERZIK_PHASE_THREE_SPOTS.yellowProtect);
    expect(covered.map(({ target }) => target.kind === 'attached' && target.actorId)).toEqual([USER, ONE]);
    expect(team.chat().filter((line) => line.includes('protects you'))).toHaveLength(1);
  });

  it('are shared again once the other has died', () => {
    const team = phaseThree(3);
    special(team, 'yellows').step();
    const [a, b] = team.encounter['yellow']?.tiles ?? [];
    team.step(11);
    team.putAll([a, a, b]);
    team.killNextTick(ONE);
    team.step(3);
    expect(team.victims('Verzik power blast')).toEqual([]);
  });
});

describe('the green ball', () => {
  const ball = (team: Team) => team.encounter['greenBall'];

  it.each(TEAM_GREEN_BALLS)('passes as recorded: %j', ({ legs }) => {
    const names = [...new Set(legs.flatMap(({ to, players }) => [...Object.keys(players), to]))].sort();
    const idOf = (name: string) => EVERYONE[names.indexOf(name)];
    const play = (choices: readonly number[]) => {
      let roll = choices[0];
      const team = phaseThree(names.length, { roll: () => roll });
      const cast = team.tick + 1;
      special(team, 'green').step();
      let goesOn = ball(team)?.recipientId === idOf(legs[0].to);
      for (const [index, leg] of legs.entries()) {
        if (!goesOn || index > choices.length - 1) break;
        team.to(cast + leg.land - 1);
        for (const [name, tile] of Object.entries(leg.players)) team.put(idOf(name), tile);
        // One who is no longer in the recording has died on the way.
        if (!(leg.to in leg.players)) {
          team.setHp(idOf(leg.to), 1);
          team.actor(idOf(leg.to)).alive = false;
        }
        roll = choices[index + 1] ?? 0.5;
        const before = team.engine.getDamageHistory().length;
        team.step();
        const hit = team.engine.getDamageHistory().slice(before);
        expect(hit.map(({ targetId }) => targetId).sort()).toEqual(leg.hits.map(idOf).sort());
        const recorded = legs[index + 1];
        for (const { baseDamage } of hit) {
          if (recorded === undefined) expect(baseDamage).toBeGreaterThanOrEqual(74);
          else expect(baseDamage).toBeLessThanOrEqual(10);
        }
        goesOn = recorded === undefined ? ball(team) === null : ball(team)?.recipientId === idOf(recorded.to);
        if (goesOn && recorded) expect(ball(team)?.landTick).toBe(cast + recorded.land);
      }
      return goesOn;
    };
    const choices: number[] = [];
    for (let leg = 0; leg <= legs.length; leg++) {
      const works = [0.1, 0.3, 0.5, 0.7, 0.9].find((choice) => play([...choices, choice]));
      expect(works, `leg ${leg}`).toBeDefined();
      choices.push(works as number);
    }
  });

  it.each([2, 3, 4, 5])('is at any of %i, while she faces her tank', (size) => {
    const team = phaseThree(size);
    setTank(team, ONE);
    const got = new Set<ActorId>();
    for (let i = 0; i < 12 * size; i++) {
      special(team, 'green').step();
      setTank(team, ONE);
      got.add(ball(team)?.recipientId ?? '');
      const [x, y] = team.tileOf(ONE);
      const [herX, herY] = team.bossThree.position;
      const bearing = ((Math.atan2(herX + 3 - x, herY + 3 - y) * 1024) / Math.PI + 2048) % 2048;
      expect(Math.abs(team.bossThree.facing - bearing)).toBeLessThanOrEqual(1);
    }
    expect([...got].sort()).toEqual([...team.ids].sort());
    const warned = team.chat().filter((line) => line.includes('in your direction')).length;
    expect(warned).toBeGreaterThan(0);
    expect(warned).toBeLessThan(12 * size);
  });

  it('ends with the full hit once it has been to as many players as are left', () => {
    const team = phaseThree(3);
    const together: Coordinate[] = [
      [20, 17],
      [21, 17],
      [22, 17],
    ];
    team.putAll(together);
    special(team, 'green').step();
    const visited: ActorId[] = [ball(team)?.recipientId ?? ''];
    while (team.tick < 60) {
      const before = ball(team)?.landTick;
      team.step();
      const now = ball(team);
      if (now && now.landTick !== before) visited.push(now.recipientId);
    }
    expect(visited).toHaveLength(3);
    expect(new Set(visited).size).toBe(3);
    const heavy = team.engine.getDamageHistory().filter(({ baseDamage }) => baseDamage >= 74);
    expect(heavy.map(({ targetId }) => targetId)).toEqual([visited[2]]);
    const impacts = team
      .cues()
      .flatMap(({ graphics }) => graphics)
      .filter(({ spotAnimId }) => spotAnimId === VERZIK_PHASE_THREE_SPOTS.greenImpact);
    expect(impacts.map(({ target }) => target.kind === 'attached' && target.actorId)).toEqual([visited[2]]);
  });

  it('leaves the basics in flight alone when it passes', () => {
    const team = phaseThree(2, { roll: () => 0.5, mechanics: NO_SPECIALS });
    team.putAll([
      [20, 17],
      [21, 17],
    ]);
    team.encounter['greenBall'] = { recipientId: USER, landTick: team.tick + 3, passedBy: null, legs: 1 };
    basic(team);
    const inFlight = team.world.pendingHits.length;
    expect(inFlight).toBe(2);
    team.step(2);
    expect(team.world.pendingHits.filter(({ attackKind }) => attackKind !== 'typeless')).toHaveLength(inFlight);
  });

  it('goes with her, and with a practice jump', () => {
    const team = phaseThree(2);
    special(team, 'green').step(3);
    team.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-three' });
    team.step();
    team.hold();
    team.step(10);
    expect(ball(team)).toBeNull();
    expect(team.engine.getDamageHistory().filter(({ baseDamage }) => baseDamage >= 74)).toEqual([]);
  });
});

describe('tornadoes', () => {
  const tornadoes = (team: Team) => team.world.getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID);
  function enrage(size: number, options: TeamOptions = {}): Team {
    const team = phaseThree(size, options);
    team.bossThree.vitals.hp = 500;
    return team.step();
  }

  it.each([1, 2, 3, 4, 5])('are one for each of %i alive, near their owner', (size) => {
    const team = enrage(size);
    expect(tornadoes(team).map(({ id }) => id)).toEqual(team.ids.map(verzikTornadoId));
    for (const id of team.ids) {
      const distance = chebyshevDistance(team.npc(verzikTornadoId(id)).position, team.tileOf(id));
      expect(distance).toBeGreaterThanOrEqual(2);
      expect(distance).toBeLessThanOrEqual(8);
    }
    const dead = phaseThree(3);
    dead.killNextTick(ONE);
    dead.step();
    dead.bossThree.vitals.hp = 500;
    dead.step();
    expect(tornadoes(dead).map(({ id }) => id)).toEqual([USER, TWO].map(verzikTornadoId));
  });

  it('chase their owner alone, and pass through everyone else', () => {
    const team = enrage(3);
    team.hold();
    const mine = team.npc(verzikTornadoId(ONE));
    const from = chebyshevDistance(mine.position, team.tileOf(ONE));
    team.put(USER, mine.position);
    for (let i = 0; i < from - 1; i++) {
      team.put(USER, mine.position);
      team.put(TWO, mine.position);
      team.step();
    }
    const contacts = team.victims('Verzik tornado');
    expect(contacts).not.toContain(TWO);
    team.step(4);
    expect(team.victims('Verzik tornado')).toContain(ONE);
  });

  it('heal her three times what theirs did, name who fed her, and come back for that one', () => {
    const team = enrage(3);
    team.hold();
    const before = team.bossThree.vitals.hp;
    team.setHp(TWO, 80);
    team.put(USER, [20, 20]);
    for (const id of [USER, ONE]) team.world.removeActor(verzikTornadoId(id));
    team.npc(verzikTornadoId(TWO)).position = [...team.tileOf(TWO)];
    team.step();
    const hit = team.tick;
    expect(team.hits('Verzik tornado')).toEqual([{ tick: hit, targetId: TWO, baseDamage: 40 }]);
    expect(team.bossThree.vitals.hp - before).toBe(120);
    expect(team.said("I'm healing Verzik!")).toEqual([TWO]);
    team.to(hit + 15);
    expect(tornadoes(team)).toEqual([]);
    team.step();
    expect(tornadoes(team).map(({ id }) => id)).toEqual([verzikTornadoId(TWO)]);
  });

  it('stop as their owner dies, leave nine ticks later, and heal nothing', () => {
    const team = enrage(2);
    team.hold();
    const before = team.bossThree.vitals.hp;
    team.killNextTick(ONE);
    team.step();
    const died = team.tick;
    const { position } = team.npc(verzikTornadoId(ONE));
    const stopped = [...position];
    team.to(died + 8);
    expect(team.npc(verzikTornadoId(ONE)).position).toEqual(stopped);
    team.step();
    expect(team.world.getNpc(verzikTornadoId(ONE))).toBeNull();
    team.step(20);
    expect(team.world.getNpc(verzikTornadoId(ONE))).toBeNull();
    const fed = team.hits('Verzik tornado').filter(({ targetId }) => targetId === ONE);
    expect(fed).toEqual([]);
    expect(team.bossThree.vitals.hp).toBeGreaterThanOrEqual(before);
  });
});

describe('combat Nylocas', () => {
  const crabs = (team: Team) => team.world.getNpcs().filter(isVerzikNylocas);

  it.each([1, 2, 3, 4, 5])('are one to %i, evenly, on tiles of their own', (size) => {
    const counts = new Map<number, number>();
    const team = phaseThree(size);
    for (let i = 0; i < 60 * size; i++) {
      special(team, 'nylocas').step();
      const wave = crabs(team);
      counts.set(wave.length, (counts.get(wave.length) ?? 0) + 1);
      expect(new Set(wave.map(({ position }) => position.join())).size).toBe(wave.length);
      expect(new Set(wave.map(({ id }) => id)).size).toBe(wave.length);
      if (wave.length === 1) expect(wave[0].position).toEqual([31, 32]);
      for (const { id } of wave) team.world.removeActor(id);
    }
    for (let count = 1; count <= size; count++) {
      expect(counts.get(count), `${count}`).toBeGreaterThan(35);
      expect(counts.get(count), `${count}`).toBeLessThanOrEqual(size === 1 ? 60 : 90);
    }
    expect([...counts.keys()].every((count) => count <= size)).toBe(true);
  });

  it('pick someone as they set off, once more on the next tick, and then keep to them', () => {
    const team = phaseThree(5);
    const target = () => [...team.encounter['nylocasTargets'].values()].join();
    const seen: string[][] = [];
    for (let i = 0; i < 40; i++) {
      special(team, 'nylocas').step();
      for (const { id } of crabs(team).slice(1)) team.world.removeActor(id);
      team.step(2);
      expect(target()).toBe('');
      const ticks: string[] = [];
      for (let age = 3; age <= 9; age++) {
        team.step();
        ticks.push(target());
      }
      seen.push(ticks);
      for (const { id } of crabs(team)) team.world.removeActor(id);
      team.encounter['nylocasTargets'].clear();
    }
    expect(seen.some(([first, second]) => first !== second)).toBe(true);
    for (const [, second, ...later] of seen) expect(new Set(later)).toEqual(new Set([second]));
    expect(new Set(seen.map(([, second]) => second)).size).toBe(5);
  });

  it('light only beside the one they chase, and hit everyone in reach', () => {
    const team = phaseThree(3);
    team.putAll([
      [22, 18],
      [40, 18],
      [23, 19],
    ]);
    special(team, 'nylocas').step();
    const [actor, ...others] = crabs(team);
    for (const { id } of others) team.world.removeActor(id);
    actor.position = [20, 18];
    team.step(4);
    // Chasing the second, it walks past the first and third, who are right beside it.
    team.encounter['nylocasTargets'].set(actor.id, ONE);
    actor.position = [20, 18];
    team.step(2);
    expect(actor.state.explodesAt).toBeNull();
    team.put(ONE, [actor.position[0] + 2, actor.position[1]]);
    team.put(USER, [actor.position[0] + 1, actor.position[1] + 3]);
    team.put(TWO, [actor.position[0] + 8, actor.position[1]]);
    team.step();
    expect(actor.state.explodesAt).toBe(team.tick + 2);
    team.step(2);
    expect(team.hits('Verzik Nylocas')).toEqual([
      { tick: team.tick, targetId: USER, baseDamage: 24 },
      { tick: team.tick, targetId: ONE, baseDamage: 40 },
    ]);
  });

  it('go on after someone who has died, and explode on the body', () => {
    const team = phaseThree(2);
    special(team, 'nylocas').step();
    const [actor, ...others] = crabs(team);
    for (const { id } of others) team.world.removeActor(id);
    team.step(4);
    team.encounter['nylocasTargets'].set(actor.id, ONE);
    team.put(ONE, [actor.position[0] - 4, actor.position[1]]);
    team.killNextTick(ONE);
    team.step(12);
    expect(crabs(team)).toEqual([]);
    expect(team.cues().some(({ animations }) => animations.some(({ clipId }) => clipId === 'explode'))).toBe(true);
    expect(team.encounter['nylocasTargets'].get(actor.id)).toBe(ONE);
  });

  it.each(TEAM_NYLOCAS_BLASTS)('take $hpLost at scale $scale from $nylocas on $player ($source)', (recorded) => {
    const team = phaseThree(1, { mechanics: { [RAID_SCALE_KEY]: String(recorded.scale) } });
    team.put(USER, recorded.player);
    special(team, 'nylocas').step();
    const [actor] = crabs(team);
    actor.spawnTick = team.tick - 10;
    actor.position = [...recorded.nylocas];
    actor.state.explodesAt = team.tick + 1;
    team.step();
    expect(team.hits('Verzik Nylocas')).toEqual([{ tick: team.tick, targetId: USER, baseDamage: recorded.hpLost }]);
  });
});
