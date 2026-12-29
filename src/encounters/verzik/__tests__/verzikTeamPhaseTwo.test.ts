import { describe, expect, it } from 'vitest';
import type { ActorId } from '../../../core/actors/types';
import { chebyshevDistanceToRect } from '../../../core/combat/chebyshevDistance';
import type { Coordinate } from '../../../types/simulation';
import { PrayerType } from '../../../types/simulation';
import {
  VERZIK_ACTOR_ID,
  VERZIK_BOUNCE_PLAYER_SEQ_ID,
  VERZIK_FOOTPRINT,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_PHASE_TWO_SPOTS,
  VERZIK_URNBOMB_PROJECTILE_ID,
} from '../constants';
import { phaseTwoProjectileImpactTicks } from '../hazards';
import { VERZIK_PURPLE_NYLOCAS_KEY } from '../VerzikEncounter';
import { TEAM_BOUNCES, TEAM_LIGHTNING, TEAM_REDS, TEAM_URN_VOLLEYS } from './fixtures/verzikTeamCapture';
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

/** Phase 2 with simulated partners. What one player meets is pinned by `VerzikEncounter.test.ts`. */

installRoomForEachTest();

const FAR: readonly Coordinate[] = [
  [28, 20],
  [36, 21],
  [37, 30],
  [27, 31],
  [39, 22],
];
/** Beside her and under her, all out of each other's way. */
const NEAR: readonly Coordinate[] = [
  [30, 26],
  [34, 26],
  [32, 24],
  [32, 28],
  [32, 26],
];
const inReach = (tile: Coordinate) =>
  chebyshevDistanceToRect(...tile, ...VERZIK_FOOTPRINT.position, VERZIK_FOOTPRINT.size) <= 1;
/** Rolls `values` in turn, and then the last of them for good. */
function rolls(...values: readonly number[]) {
  const left = [...values];
  return () => (left.length > 1 ? (left.shift() as number) : left[0]);
}
/** A roll that picks the one at `index` among `count`. */
const pick = (index: number, count: number) => (index + 0.5) / count;

/** In Phase 2 from the first tick, with nobody hurt and her turns held until `turn`. No purple unless asked. */
function phaseTwo(size: number, options: TeamOptions = {}): Team {
  const team = new Team(size, {
    start: 'phase-two-combat',
    ...options,
    mechanics: { [VERZIK_PURPLE_NYLOCAS_KEY]: false, ...options.mechanics },
  });
  team.hold();
  return team.to(1);
}
function turn(team: Team): Team {
  team.bossTwo.combat.nextActionTick = team.tick + 1;
  team.step().hold();
  return team;
}
const projectiles = (team: Team, spotAnimId: number) =>
  team.cues(team.lastEvents).flatMap((cue) => cue.projectiles.filter((shot) => shot.spotAnimId === spotAnimId));
/** Whose turn it was, from the way she turned. */
function faced(team: Team): ActorId {
  const { facing } = team.bossTwo;
  const off = (id: ActorId) => {
    const [x, y] = team.tileOf(id);
    const bearing = (Math.atan2(32 - x, 26 - y) * 1024) / Math.PI;
    const turnBy = (((facing - bearing) % 2048) + 2048) % 2048;
    return Math.min(turnBy, 2048 - turnBy);
  };
  return [...team.ids].sort((a, b) => off(a) - off(b))[0];
}

describe('whom her turn is for', () => {
  it.each([2, 3, 4, 5])('is anyone of %i out of reach, afresh each turn', (size) => {
    const team = phaseTwo(size);
    team.putAll(FAR);
    const turns: ActorId[] = [];
    for (let i = 0; i < 60 * size; i++) {
      turns.push(faced(turn(team)));
      // Past the landing: a tile still marked would leave her as she stands.
      team.step(4);
    }
    for (const id of team.ids) {
      const count = turns.filter((target) => target === id).length;
      expect(count, id).toBeGreaterThan(35);
      expect(count, id).toBeLessThan(90);
    }
    const repeats = turns.filter((target, index) => index > 0 && target === turns[index - 1]).length;
    expect(repeats / turns.length).toBeGreaterThan(0.6 / size);
    expect(repeats / turns.length).toBeLessThan(1.5 / size);
  });

  it.each([2, 3, 4, 5])('is a bounce half the time with one of %i in reach, and a shot is never at them', (size) => {
    for (const near of [1, size - 1]) {
      const team = phaseTwo(size);
      let bounces = 0;
      for (let i = 0; i < 120; i++) {
        team.putAll([...NEAR.slice(0, near), ...FAR.slice(near, size)]);
        const before = team.clips(VERZIK_ACTOR_ID).length;
        turn(team);
        const [, clip] = team.clips(VERZIK_ACTOR_ID)[before] ?? [];
        const target = faced(team);
        if (clip === 'bounce') {
          bounces++;
          expect(inReach(team.tileOf(target))).toBe(true);
        } else if (clip !== undefined) {
          expect(inReach(team.tileOf(target))).toBe(false);
        }
        team.step(5);
      }
      expect(bounces).toBeGreaterThan(42);
      expect(bounces).toBeLessThan(78);
    }
  });

  it.each([1, 2, 3, 4, 5])('is always a bounce with all %i in reach', (size) => {
    const team = phaseTwo(size);
    for (let i = 0; i < 15; i++) {
      team.putAll(NEAR);
      turn(team);
      expect(team.clips(VERZIK_ACTOR_ID)).toHaveLength(i + 1);
      team.step(6);
    }
    expect(team.clips(VERZIK_ACTOR_ID).every(([, clip]) => clip === 'bounce')).toBe(true);
  });

  it('is never a player who has died', () => {
    const team = phaseTwo(3);
    team.putAll(FAR);
    team.killNextTick(ONE);
    team.step();
    for (let i = 0; i < 40; i++) {
      expect(faced(turn(team))).not.toBe(ONE);
      team.step(4);
    }
  });
});

describe('the bounce', () => {
  it.each(TEAM_BOUNCES)('matches $source at tick $tick', ({ players, bounced }) => {
    const names = Object.keys(players);
    const near = names.filter((name) => inReach(players[name]));
    const far = names.length - near.length;
    const index = bounced === null ? 0 : near.indexOf(bounced);
    const choice = bounced === null ? pick(0, far) : pick(index, near.length);
    const team = phaseTwo(names.length, {
      roll: far === 0 ? rolls(choice) : rolls(bounced === null ? 0.75 : 0.25, choice),
    });
    team.putAll(Object.values(players));
    turn(team).step();
    expect(team.victims('Verzik bounce')).toEqual(bounced === null ? [] : [EVERYONE[names.indexOf(bounced)]]);
  });

  it('knocks back, stuns and binds only its victim, partner or user', () => {
    for (const [index, victim] of [USER, ONE].entries()) {
      const team = phaseTwo(2, {
        roll: rolls(pick(index, 2)),
        inputs: { 1: { 8: [{ kind: 'walk', to: [40, 20] }] } },
      });
      team.putAll(NEAR);
      turn(team).step();
      const moved = team.events.filter((event) => event.type === 'player_forced_move');
      expect(moved).toHaveLength(1);
      expect(moved[0]).toMatchObject({
        sequenceId: VERZIK_BOUNCE_PLAYER_SEQ_ID,
        ...(victim === USER ? {} : { actorId: victim }),
      });
      expect(team.said('Bye!')).toEqual([victim]);
      const stunned = team.encounter.getEngineRules().playerStunned;
      const ruleFor = (id: ActorId) =>
        typeof stunned === 'function' && stunned({ tick: team.tick + 3, player: team.actor(id), world: team.world });
      expect(ruleFor(victim)).toBe(true);
      expect(ruleFor(victim === USER ? ONE : USER)).toBe(false);
      // The click made on tick 8, five after the hit, is dropped by the bind on its victim alone.
      const before = [...team.tileOf(ONE)];
      team.to(8);
      if (victim === ONE) expect(team.tileOf(ONE)).toEqual(before);
      else expect(team.tileOf(ONE)).not.toEqual(before);
    }
  });

  it('is lost when its victim dies first, and the fight goes on', () => {
    const team = phaseTwo(3, { roll: rolls(0.25, pick(0, 1), 0.9) });
    team.putAll([FAR[0], NEAR[0], FAR[1]]);
    turn(team);
    expect(team.clips(VERZIK_ACTOR_ID)).toEqual([[2, 'bounce']]);
    team.setHp(ONE, 1);
    team.killNextTick(ONE);
    // Dead by the end of the hazards, the bounce among them: it moves a body, and hits it for nothing.
    team.step(2);
    expect(team.actor(ONE).alive).toBe(false);
    turn(team);
    expect(team.clips(VERZIK_ACTOR_ID)).toHaveLength(2);
  });
});

describe('urnbombs', () => {
  it.each(TEAM_URN_VOLLEYS)('fall one a tile, together, as recorded: %j', ({ players, marks, flightCycles }) => {
    const tiles = Object.values(players);
    const far = tiles.filter((tile) => !inReach(tile));
    const volleys = far.map((_, index) => {
      const team = phaseTwo(tiles.length, {
        roll: far.length === tiles.length ? rolls(pick(index, far.length)) : rolls(0.75, pick(index, far.length)),
      });
      team.putAll(tiles);
      return projectiles(turn(team), VERZIK_URNBOMB_PROJECTILE_ID).map(
        ({ target, endDelayCycles, startDelayCycles }) => ({
          tile: 'position' in target ? target.position : null,
          flight: endDelayCycles - startDelayCycles,
        }),
      );
    });
    const sorted = (list: readonly unknown[]) => list.map((tile) => JSON.stringify(tile)).sort();
    for (const volley of volleys) expect(sorted(volley.map(({ tile }) => tile))).toEqual(sorted(marks));
    expect(volleys.some((volley) => volley.every(({ flight }) => flight === flightCycles))).toBe(true);
  });

  it('skip a tile still marked, and take the turn for the rest', () => {
    const team = phaseTwo(2, { roll: rolls(pick(1, 2)) });
    team.putAll([
      [32, 18],
      [42, 26],
    ]);
    turn(team);
    expect(projectiles(team, VERZIK_URNBOMB_PROJECTILE_ID)).toHaveLength(2);
    team.put(USER, [32, 17]);
    team.step(3);
    turn(team);
    const [only, ...rest] = projectiles(team, VERZIK_URNBOMB_PROJECTILE_ID);
    expect(rest).toEqual([]);
    expect(only.target).toMatchObject({ position: [32, 17] });
  });

  it('hit whoever is on the tile as they land, each through their own prayer', () => {
    const team = phaseTwo(3);
    team.putAll([FAR[0], FAR[0], FAR[1]]);
    turn(team);
    const landing = team.tick + Math.max(...[FAR[0], FAR[1]].map(phaseTwoProjectileImpactTicks));
    // The third steps off theirs and onto the other two's.
    team.put(TWO, FAR[0]);
    team.actor(ONE).activePrayer = PrayerType.ProtectRange;
    team.to(landing);
    const damage = new Map(
      team.engine.getDamageHistory().map(({ targetId, effectiveDamage }) => [targetId, effectiveDamage]),
    );
    expect([...damage.keys()].sort()).toEqual([ONE, TWO, USER].sort());
    expect(damage.get(ONE)).toBeLessThanOrEqual(25);
    expect(damage.get(TWO)).toBeGreaterThanOrEqual(30);
    team.step();
    expect(team.said("I'm eating cabbages!").sort()).toEqual([ONE, TWO, USER].sort());
  });

  it('do not mark a player who has died, and land on nobody where one lies', () => {
    const team = phaseTwo(3);
    team.putAll(FAR);
    turn(team);
    team.killNextTick(ONE);
    team.step(4);
    expect(team.victims('Verzik urnbomb').filter((id) => id === ONE)).toHaveLength(1);
    turn(team);
    const marked = projectiles(team, VERZIK_URNBOMB_PROJECTILE_ID).map(
      ({ target }) => 'position' in target && target.position,
    );
    expect(marked).toHaveLength(2);
    expect(marked).not.toContainEqual(FAR[1]);
  });
});

describe('lightning', () => {
  /** A bolt already on its way to `first`, landing `land` ticks from now. */
  const bolt = (team: Team, first: ActorId, land: number) =>
    team.phaseTwo['hazards'].push({ kind: 'lightning', targetId: first, passed: [], tick: team.tick + land });
  const next = (team: Team) =>
    team.phaseTwo['hazards']
      .filter(({ tick }) => tick > team.tick)
      .flatMap((hit) =>
        hit.kind === 'lightning'
          ? [{ to: hit.targetId, tick: hit.tick }]
          : hit.kind === 'lightning-on-her'
            ? [{ to: 'her', tick: hit.tick }]
            : [],
      );

  it.each(TEAM_LIGHTNING.map((chain, index) => [index, chain] as const))('follows recorded bolt %i', (_, { legs }) => {
    // Each choice of the recorded bolt has to be one she can roll, and nothing else about it is left to chance.
    const names = Object.keys(legs[0].players ?? {});
    const idOf = (name: string) => (name === 'her' ? 'her' : EVERYONE[names.indexOf(name)]);
    const play = (choices: readonly number[]) => {
      let roll = 0.5;
      const team = phaseTwo(names.length, { roll: () => roll });
      const start = team.tick;
      bolt(team, idOf(legs[0].to), legs[0].land);
      let goesOn = true;
      for (const [index, leg] of legs.entries()) {
        if (!goesOn || index >= choices.length) break;
        team.to(start + leg.land - 1);
        for (const [name, tile] of Object.entries(leg.players ?? {})) team.put(idOf(name), tile);
        roll = choices[index] ?? 0.5;
        team.step();
        const recorded = legs[index + 1];
        const following = next(team);
        goesOn =
          recorded === undefined
            ? following.length === 0
            : following[0]?.to === idOf(recorded.to) && following[0].tick === start + recorded.land;
        if (goesOn && recorded?.to === 'her') {
          const [{ target }] = projectiles(team, VERZIK_PHASE_TWO_SPOTS.lightning);
          goesOn = 'position' in target && String(target.position) === String(recorded.tile);
        }
      }
      return { team, goesOn };
    };
    const choices: number[] = [];
    for (let leg = 0; leg < legs.length; leg++) {
      const works = [0.1, 0.3, 0.5, 0.7, 0.9].find((choice) => play([...choices, choice]).goesOn);
      expect(works, `leg ${leg + 1}`).toBeDefined();
      choices.push(works as number);
    }
    const { team } = play(choices);
    const dealt = team.hits('Verzik lightning');
    const struck = legs.filter(({ to }) => to !== 'her');
    expect(dealt.map(({ targetId }) => targetId)).toEqual(struck.map(({ to }) => idOf(to)));
    for (const [index, { baseDamage }] of dealt.entries()) {
      const last = index === legs.length - 1;
      expect(baseDamage).toBeGreaterThanOrEqual(last ? 45 : 3);
      expect(baseDamage).toBeLessThanOrEqual(last ? 49 : 7);
    }
    if (struck.length < legs.length) {
      const lost = team.bossTwo.vitals.maxHp - team.bossTwo.vitals.hp;
      expect(lost).toBeGreaterThanOrEqual(15);
      expect(lost).toBeLessThanOrEqual(20);
    }
  });

  it('stops where nobody else is within nine tiles, and on the fourth player', () => {
    const line: Coordinate[] = [
      [20, 16],
      [29, 16],
      [39, 16],
    ];
    const short = phaseTwo(3);
    short.putAll(line);
    bolt(short, USER, 1);
    short.step(8);
    expect(short.victims('Verzik lightning')).toEqual([USER, ONE]);
    expect(short.hits('Verzik lightning').map(({ baseDamage }) => baseDamage >= 45)).toEqual([false, true]);

    const long = phaseTwo(5);
    long.putAll([
      [28, 16],
      [30, 16],
      [32, 16],
      [34, 16],
      [36, 16],
    ]);
    bolt(long, USER, 1);
    long.step(16);
    const reached = long.victims('Verzik lightning');
    expect(reached).toHaveLength(4);
    expect(new Set(reached).size).toBe(4);
    expect(long.hits('Verzik lightning').map(({ baseDamage }) => baseDamage >= 45)).toEqual([
      false,
      false,
      false,
      true,
    ]);
  });

  it('is weak only for a lone player, never for the last one of a team', () => {
    const alone = phaseTwo(1);
    alone.putAll(FAR);
    bolt(alone, USER, 1);
    alone.step();
    expect(alone.hits('Verzik lightning')[0].baseDamage).toBeLessThanOrEqual(14);

    const survivor = phaseTwo(3);
    survivor.putAll(FAR);
    survivor.killNextTick(ONE);
    survivor.step();
    survivor.killNextTick(TWO);
    survivor.step();
    bolt(survivor, USER, 1);
    survivor.step();
    expect(survivor.hits('Verzik lightning').at(-1)).toMatchObject({ targetId: USER });
    expect(survivor.hits('Verzik lightning').at(-1)?.baseDamage).toBeGreaterThanOrEqual(45);
  });

  it('spares each wearer of insulated boots their own share', () => {
    const team = phaseTwo(2, { roll: rolls(0.99), equipment: { 1: { boots: 7159 } } });
    team.putAll([
      [28, 16],
      [30, 16],
    ]);
    bolt(team, USER, 1);
    team.step(4);
    const [pass, last] = team.hits('Verzik lightning');
    expect(pass).toMatchObject({ targetId: USER, baseDamage: 7 });
    expect(last.targetId).toBe(ONE);
    expect(last.baseDamage).toBeGreaterThanOrEqual(27);
    expect(last.baseDamage).toBeLessThanOrEqual(29);
  });

  it('is lost with the player it was for', () => {
    const team = phaseTwo(3);
    team.putAll(FAR);
    bolt(team, ONE, 3);
    team.killNextTick(ONE);
    team.step(12);
    expect(team.victims('Verzik lightning')).toEqual([]);
    expect(next(team)).toEqual([]);
  });

  it('comes after four urn turns, at whoever the turn is for', () => {
    const team = phaseTwo(2, { roll: rolls(pick(1, 2)) });
    team.putAll(FAR);
    for (let i = 0; i < 4; i++) turn(team).step(3);
    turn(team);
    expect(projectiles(team, VERZIK_PHASE_TWO_SPOTS.lightning).map(({ target }) => target)).toEqual([
      expect.objectContaining({ actorId: ONE }),
    ]);
  });
});

describe('purple', () => {
  it('goes to whoever the turn is for and hits everyone at the landing', () => {
    const team = phaseTwo(4, {
      roll: rolls(pick(1, 4), 0, pick(0, 4), 0),
      mechanics: { [VERZIK_PURPLE_NYLOCAS_KEY]: true },
    });
    team.putAll([FAR[0], FAR[1], FAR[2], FAR[3]]);
    turn(team);
    const [shot] = projectiles(team, VERZIK_PHASE_TWO_SPOTS.purple);
    expect(shot.target).toEqual({ kind: 'tile', position: FAR[1] });
    const [x, y] = FAR[1];
    team.putAll([
      [x + 1, y + 1],
      [x, y],
      [x + 2, y],
      [x - 1, y],
    ]);
    team.step(shot.endDelayCycles / 30);
    const hurt = team.hits('Verzik purple projectile');
    expect(hurt.map(({ targetId }) => targetId)).toEqual([USER, ONE, THREE]);
    for (const { targetId, baseDamage } of hurt) {
      if (targetId === ONE) continue;
      expect(baseDamage).toBeGreaterThanOrEqual(8);
      expect(baseDamage).toBeLessThanOrEqual(12);
    }
    expect(team.world.getNpcs().filter(({ id }) => id === 'verzik-athanatos')).toHaveLength(1);
  });
});

describe('reds', () => {
  const reds = (team: Team) => team.world.getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_MATOMENOS_NPC_ID);
  function summon(size: number, dead: readonly ActorId[] = [], options: TeamOptions = {}): Team {
    const team = phaseTwo(size, options);
    team.putAll(FAR);
    for (const id of dead) {
      team.killNextTick(id);
      team.step();
    }
    team.bossTwo.vitals.hp = 900;
    return turn(team);
  }

  it.each(TEAM_REDS)('are $tiles.length for $alive alive ($source at tick $tick)', ({ alive, tiles }) => {
    expect(reds(summon(alive)).map(({ position }) => position)).toEqual(tiles);
    if (alive === 5) return;
    // The same when others came and died.
    expect(reds(summon(alive + 1, [EVERYONE[alive]])).map(({ position }) => position)).toEqual(tiles);
  });

  it('heal her by what each has left, and wander about their own spot', () => {
    const team = summon(3);
    const [west, east] = reds(team);
    team.hold();
    west.vitals.hp = 40;
    east.vitals.hp = 25;
    const spots = [
      [27, 26],
      [35, 26],
    ];
    team.to(41, () => {
      for (const [index, { position }] of reds(team).entries()) {
        expect(Math.abs(position[0] - spots[index][0])).toBeLessThanOrEqual(3);
        expect(Math.abs(position[1] - spots[index][1])).toBeLessThanOrEqual(3);
      }
    });
    expect(new Set([west, east].map(({ position }) => position.join())).size).toBe(2);
    const before = team.bossTwo.vitals.hp;
    team.step();
    expect(team.bossTwo.vitals.hp - before).toBe(65);
    team.step(6);
    expect(reds(team)).toEqual([]);
  });

  it('lets one be killed while the other goes on to heal her', () => {
    const team = summon(2);
    team.hold();
    const [west, east] = reds(team);
    east.vitals.hp = 1;
    team.setHp(ONE, 99);
    team.engine['applyNpcImpact']({
      attackerId: west.id,
      targetId: east.id,
      attackKind: 'typeless',
      style: 'typeless',
      rolledDamage: 10,
      accuracySucceeded: true,
      sourceDeathPolicy: 'persist',
    });
    team.step(8);
    expect(reds(team).map(({ id }) => id)).toEqual([west.id]);
    const before = team.bossTwo.vitals.hp;
    team.to(42);
    expect(team.bossTwo.vitals.hp - before).toBe(150);
  });

  describe('the blood spell', () => {
    /** One cast at the first of `tiles`: whom it hit, with what, and what it healed. */
    function cast(tiles: readonly Coordinate[], options: TeamOptions = {}, prayers: readonly PrayerType[] = []) {
      const team = summon(tiles.length, [], options);
      for (const { id } of reds(team)) team.world.removeActor(id);
      team.putAll(tiles);
      team.bossTwo.formulaStats!.levels.magic = 4000;
      for (const [index, prayer] of prayers.entries()) team.actor(team.ids[index]).activePrayer = prayer;
      team.step(11);
      turn(team);
      expect(projectiles(team, VERZIK_PHASE_TWO_SPOTS.blood)).toHaveLength(1);
      const splashes = team
        .cues(team.lastEvents)
        .flatMap(({ graphics }) => graphics)
        .flatMap(({ target }) => (target.kind === 'attached' ? [target.actorId] : []));
      const before = team.bossTwo.vitals.hp;
      // It follows whoever it is for.
      team.putAll(tiles.map(([x, y]): Coordinate => [x, y - 3]));
      team.step(phaseTwoProjectileImpactTicks(tiles[0]));
      return { hits: team.hits('Verzik blood spell'), healed: team.bossTwo.vitals.hp - before, splashes, team };
    }
    const atUser = () => rolls(0.0001);

    it('reaches everyone within a tile of its target, wherever they go', () => {
      const { hits, healed, splashes } = cast(
        [
          [28, 20],
          [29, 21],
          [28, 22],
          [28, 20],
        ],
        { roll: atUser() },
      );
      expect(hits.map(({ targetId }) => targetId)).toEqual([USER, ONE, THREE]);
      expect(splashes).toEqual([USER, ONE, THREE]);
      expect(healed).toBe(hits.reduce((sum, { baseDamage }) => sum + Math.floor(baseDamage / 2), 0));
      expect(new Set(hits.map(({ baseDamage }) => baseDamage)).size).toBeGreaterThan(1);
    });

    it('meets each one’s own prayer', () => {
      const { team } = cast(
        [
          [28, 20],
          [29, 20],
        ],
        { roll: atUser() },
        [PrayerType.ProtectRange, PrayerType.ProtectMagic],
      );
      const taken = team.engine.getDamageHistory().filter(({ source }) => source === 'Verzik blood spell');
      expect(taken.find(({ targetId }) => targetId === ONE)?.effectiveDamage).toBe(0);
    });
  });
});

describe('poison on the Athanatos', () => {
  it('is any player’s to put there', () => {
    const team = new Team(3, {
      start: 'phase-two-combat',
      equipment: { 2: { weapon: 12006 } },
      inputs: { 2: { 12: [{ kind: 'action', action: { type: 'attackTarget', targetId: 'verzik-athanatos' } }] } },
      roll: () => 0.1,
    });
    team.hold();
    team.to(2);
    team.phaseTwo['hazards'].push({ kind: 'purple', tile: [27, 21], tick: 4 });
    team.to(10);
    team.put(TWO, [29, 21]);
    team.to(20);
    expect(team.phaseTwo['poisonMarkedTick']).not.toBeNull();
  });
});

describe('a fight whose players have all but gone', () => {
  it.each([USER, FOUR])('goes on for the last one standing (%s of five)', (last) => {
    const team = phaseTwo(5, { mechanics: { [VERZIK_PURPLE_NYLOCAS_KEY]: true } });
    team.putAll(FAR);
    for (const id of team.ids.slice(1)) {
      if (id === last) continue;
      team.killNextTick(id);
      team.step();
    }
    for (let i = 0; i < 20; i++) {
      expect([USER, last]).toContain(faced(turn(team)));
      team.step(4);
    }
  });
});
