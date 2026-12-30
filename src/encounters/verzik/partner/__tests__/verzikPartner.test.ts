import { describe, expect, it, vi } from 'vitest';
import type { ActorId } from '../../../../core/actors/types';
import { observeTick, type PartnerTick } from '../../../../core/partners/observation';
import { sameTile, type Tile } from '../../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../../core/players/playerIds';
import { footprintDistance } from '../../../../npcs/verzik/actors';
import { installRoomForEachTest, ONE, THREE, TWO } from '../../__tests__/verzikTeamHelpers';
import {
  VERZIK_ACTOR_ID,
  VERZIK_ATHANATOS_NPC_ID,
  VERZIK_MATOMENOS_NPC_ID,
  VERZIK_PHASE_THREE_ID,
  VERZIK_TORNADO_NPC_ID,
} from '../../constants';
import { GREEN_PASS_RANGE, SPECIALS } from '../../hazards';
import { type Place, placesFor, poolsFor, sideOf } from '../formation';
import { verzikMelee } from '../melee';
import { distance, distanceToHer } from '../steps';
import { createVerzikObserver, type VerzikPartnerView, verzikFacts } from '../view';
import { runTile } from '../webRun';
import { Fight, type FightOptions } from './verzikPartnerFight';

/** Verzik's partners at work: whole fights, what they foresee, and what each does for the others. */

vi.setConfig({ testTimeout: 60_000 });
installRoomForEachTest();

const DAGGER = 5698;
const SCYTHE = 22325;
const partner = (slot: number): ActorId => `partner:${slot}`;
const lastView = (fight: Fight, slot: number): VerzikPartnerView => fight.minds[slot - 1].views.at(-1)!;
/** Her next turn is the special `name`, after the four basics before it. */
function makeDue(fight: Fight, name: (typeof SPECIALS)[number]): void {
  const { encounter } = fight;
  [encounter['basics'], encounter['nextSpecial']] = [0, SPECIALS.indexOf(name)];
}

/** Hitpoints without a bar over them, others' prayers, targets and hitpoints, and whose tornado is whose. */
const mislead = (source: PartnerTick): PartnerTick => {
  const { state, self } = source;
  const barred = new Set(
    state.damageHistory.filter(({ tick }) => tick === state.currentTick).map(({ targetId }) => targetId),
  );
  const npcs = state.npcs.map((npc) => ({
    ...npc,
    ...(npc.npcTypeId === VERZIK_TORNADO_NPC_ID
      ? { id: `whirl-${[...npc.id].reverse().join('')}`, archetypeId: 'nobody' }
      : {}),
    ...(barred.has(npc.id) || npc.hp === 0 ? {} : { hp: 1 }),
    ...{ targetId: self.actor.id, nextActionTick: 0, attackTimer: undefined },
  }));
  return {
    ...source,
    state: {
      ...state,
      playerHP: 1,
      attackTarget: 'nobody',
      activePrayer: null,
      npcs: [
        ...npcs.filter(({ npcTypeId }) => npcTypeId !== VERZIK_TORNADO_NPC_ID),
        ...npcs.filter(({ npcTypeId }) => npcTypeId === VERZIK_TORNADO_NPC_ID).reverse(),
      ],
      partners: state.partners?.map((other) => ({ ...other, hp: 1, attackTarget: 'nobody', activePrayer: null })),
    },
  };
};

const STAGES = ['Phase 2', 'its Reds', 'Phase 3', 'the webs', 'her enrage'] as const;
let toured: { readonly fight: Fight; readonly from: Readonly<Record<string, number>> } | null = null;
/**
 * One fight of two beside someone who stands still, from her entry to her death through all she does, which several tests
 * read. After a stretch of each stage her hitpoints are cut to what takes her to the next. The second partner has a
 * double that is misled.
 */
function tour(): NonNullable<typeof toured> {
  if (toured !== null) return toured;
  const fight = new Fight(2, { start: 'phase-two-entry', seed: 10, misled: { 2: mislead } });
  const world = fight.engine['worldState'];
  const from: Record<string, number> = {};
  const cutTo = (id: ActorId, share: number) => {
    const { vitals } = world.getNpc(id)!;
    vitals.hp = Math.min(vitals.hp, Math.max(1, Math.floor(vitals.maxHp * share)));
  };
  const goOn = (stage: (typeof STAGES)[number], begun: () => boolean) => {
    if (!fight.playUntil(begun, 80)) throw new Error(`${stage} never came`);
    from[stage] = fight.tick;
  };
  goOn('Phase 2', () => world.getNpc(VERZIK_ACTOR_ID) !== null);
  fight.play(45);
  cutTo(VERZIK_ACTOR_ID, 0.35);
  goOn('its Reds', () => world.getNpcs().some(({ npcTypeId }) => npcTypeId === VERZIK_MATOMENOS_NPC_ID));
  fight.play(40);
  cutTo(VERZIK_ACTOR_ID, 0);
  goOn('Phase 3', () => fight.her() !== null);
  goOn('the webs', () => fight.encounter['webStart'] !== null);
  fight.play(32);
  cutTo(VERZIK_PHASE_THREE_ID, 0.2);
  goOn('her enrage', () => fight.encounter['enraged']);
  fight.play(35);
  cutTo(VERZIK_PHASE_THREE_ID, 0);
  fight.finish(60);
  toured = { fight, from };
  return toured;
}

describe('a whole fight', () => {
  it('is won by two through all she does, attacking all the way and hit by next to nothing they could avoid', () => {
    const { fight, from } = tour();
    expect(fight.won).toBe(true);
    expect(fight.engine.getState().partners?.every(({ alive }) => alive)).toBe(true);
    expect(fight.avoidable().length, JSON.stringify(fight.avoidable())).toBeLessThanOrEqual(1);
    for (const [index, stage] of STAGES.entries()) {
      const until = index + 1 < STAGES.length ? from[STAGES[index + 1]] : fight.tick;
      for (const id of [ONE, TWO]) {
        const swings = fight.swings.filter(({ tick, by }) => by === id && tick >= from[stage] && tick < until).length;
        // One every five ticks, but for what her turns, her walk to the webs and the way round them take.
        expect(swings, `${id} in ${stage}`).toBeGreaterThanOrEqual(Math.floor((until - from[stage]) / 8));
      }
    }
  });
});

describe('what a partner sees', () => {
  /** Every throw and basic of hers came on a tick the view before had said she could make one; counts them. */
  function expectForetold(views: readonly VerzikPartnerView[]): number {
    let turns = 0;
    for (const [index, now] of views.slice(1).entries()) {
      const before = views[index];
      if (now.form === null || before.form !== now.form) continue;
      const thrown = now.urns.some((urn) => !before.urns.some(({ lands }) => lands === urn.lands));
      const shot = now.shot !== null && now.shot.lands !== before.shot?.lands;
      if (!thrown && !shot) continue;
      // Her first in Phase 3 is never a melee, which is what the ticks are for.
      const opens = before.form === 3 && before.tank === null && !before.turns.includes(now.tick);
      if (!opens) expect(before.turns, `on ${now.tick}`).toContain(now.tick);
      turns += 1;
    }
    return turns;
  }

  it('tells her every turn ahead, all fight', () => {
    const { views } = tour().fight.minds[0];
    expect(expectForetold(views.filter(({ form }) => form === 2))).toBeGreaterThan(8);
    expect(expectForetold(views.filter(({ form }) => form === 3))).toBeGreaterThan(8);
  });

  it('tells them after each practice jump too, whatever was going on', () => {
    const fight = new Fight(1, { seed: 3 }).play(20);
    const { views } = fight.minds[0];
    // Long enough for a turn or two of hers, the first of which counts from the jump.
    for (const [phase, ticks] of [
      ['reds', 40],
      ['webs', 50],
      ['phase-three', 20],
      ['enrage', 20],
      ['phase-two-combat', 20],
    ] as const) {
      const from = views.length - 1;
      fight.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase });
      fight.play(ticks);
      expect(expectForetold(views.slice(from)), phase).toBeGreaterThan(0);
      expect(fight.avoidable(), phase).toEqual([]);
    }
  });

  it('keeps nothing of the old fight after a practice jump', () => {
    let source: PartnerTick | null = null;
    const fight: Fight = new Fight(2, {
      ...{ start: 'phase-two-combat', seed: 4, shown: { 1: (tick) => (source = tick) } },
      // Long in the east, and now as much south of her.
      user: (tick) => (tick < 20 ? [36, 26] : [34, 23]),
    });
    fight.play(25);
    fight.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'phase-two-combat' });
    fight.play(1);
    const { views } = fight.minds[0];
    const fresh = createVerzikObserver()(observeTick(source!, views.at(-2)!, verzikFacts(source!)));
    expect(views.at(-1)).toEqual(fresh);
  });

  it.each(['the start', 'a jump', 'a walk under way'])('foresees the webs with P3 Specials off, from %s', (how) => {
    const off = { verzikP3Specials: false };
    const fight = new Fight(2, {
      start: how === 'the start' ? 'webs' : 'phase-three',
      seed: 3,
      mechanics: how === 'a walk under way' ? {} : off,
    });
    const { encounter, engine } = fight;
    fight.asleep = true;
    if (how === 'a jump') {
      fight.play(8);
      engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'webs', hpPercent: 90 });
    } else if (how === 'a walk under way') {
      expect(fight.playUntil(() => encounter['webWalk'] !== null, 90)).toBe(true);
      engine.setMechanicsConfig({ ...engine.getMechanicsConfig(), ...off });
    }
    expect(fight.playUntil(() => encounter['webStart'] !== null, 20)).toBe(true);
    for (const { views } of fight.minds) expect(views.at(-2)?.spin?.from).toBe(fight.tick);
  });

  it('tells a green ball passed on as she attacks from one of hers', () => {
    const fight = new Fight(2, { seed: 2, mechanics: { verzikP3Specials: false } });
    fight.play(8);
    const { encounter } = fight;
    const on = fight.her()!.combat.nextActionTick;
    fight.playUntil(() => fight.tick === on - 1, 10);
    for (const [id, tile] of [
      [ONE, [22, 18]],
      [TWO, [23, 18]],
    ] as const) {
      const actor = fight.engine['worldState'].getPlayerById(id)!;
      [actor.position, actor.previousPosition] = [[...tile], [...tile]];
    }
    encounter['greenBall'] = { recipientId: ONE, landTick: on, passedBy: null, legs: 1 };
    fight.play(1);
    expect(encounter['greenBall']?.recipientId).toBe(TWO);
    const view = lastView(fight, 1);
    expect(view.ball).toEqual({ to: TWO, lands: encounter['greenBall']?.landTick });
    expect(view.turns[0]).toBe(fight.her()?.combat.nextActionTick);
  });

  it('knows whom she is on nearly always, by her steps and her look', () => {
    const { fight } = tour();
    const seen = { right: 0, all: 0 };
    for (const { tick, tank } of fight.minds[1].views) {
      const really = fight.tanks.get(tick) ?? null;
      if (really === null) continue;
      seen.all += 1;
      if (tank === really) seen.right += 1;
    }
    expect(seen.all).toBeGreaterThan(80);
    expect(seen.right / seen.all).toBeGreaterThan(0.9);
  });

  it('is nothing that nobody could see, and plain data: made up otherwise, a double decides the same all fight', () => {
    // It is held to the partner beside it on every tick (`mind`).
    const { minds } = tour().fight;
    expect(minds[1].inputs.flat().length).toBeGreaterThan(100);
    const chased = minds[0].views.filter(({ tornadoes }) => tornadoes.length > 0);
    expect(chased.length).toBeGreaterThan(20);
    expect(JSON.stringify(chased.map(({ tornadoes }) => tornadoes))).not.toContain('"id"');
  });
});

describe('in Phase 2', () => {
  const standing = (id: ActorId, tile: Tile) => ({ id, tile });
  const AROUND: readonly Tile[] = [
    [36, 27],
    [28, 24],
    [32, 20],
    [35, 23],
  ];
  const sidesOf = (places: ReadonlyMap<ActorId, Place>) => [...places.values()].map(({ side }) => side).sort();

  it('they take the sides the user leaves, by party size', () => {
    const user = (tile: Tile) => ({ id: PLAYER_ACTOR_ID, tile });
    const taken = (count: number, tile: Tile) =>
      sidesOf(
        placesFor(
          AROUND.slice(0, count).map((at, index) => standing(partner(index + 1), at)),
          user(tile),
          sideOf(tile),
          new Map(),
        ),
      );
    // Two face each other, wherever the user goes.
    expect(
      [
        [36, 26],
        [28, 26],
        [32, 21],
        [32, 31],
      ].map((tile) => taken(1, tile as [number, number])),
    ).toEqual([['west'], ['east'], ['north'], ['south']]);
    expect(taken(2, [36, 26])).toEqual(['south', 'west']);
    expect(taken(2, [32, 21])).toEqual(['east', 'west']);
    expect(taken(3, [36, 26])).toEqual(['east', 'west', 'west']);
    expect(taken(4, [28, 26])).toEqual(['east', 'east', 'south', 'west']);
    expect(taken(4, [32, 21])).toEqual(['east', 'east', 'west', 'west']);
  });

  it('they keep out of one another’s blood', () => {
    const places = placesFor(
      [standing(ONE, [36, 27]), standing(TWO, [36, 25]), standing(THREE, [28, 26])],
      { id: PLAYER_ACTOR_ID, tile: [28, 27] },
      'west',
      new Map(),
    );
    const tiles = [...places.values()].map(({ tile }) => tile);
    for (const [index, tile] of tiles.entries()) {
      for (const other of tiles.slice(index + 1)) expect(distance(tile, other)).toBeGreaterThan(1);
      expect(distance(tile, [28, 27])).toBeGreaterThan(1);
    }
  });

  it('they move over when the user changes sides', () => {
    const goes = new Fight(2, {
      start: 'phase-two-combat',
      seed: 2,
      user: (tick) => (tick < 30 ? [36, 26] : [28, 26]),
    });
    goes.play(28);
    const before = [1, 2].map((slot) => lastView(goes, slot).place?.side);
    goes.play(30);
    const after = [1, 2].map((slot) => lastView(goes, slot).place?.side);
    expect(before).not.toContain('east');
    expect(after).not.toContain('west');
    for (const slot of [1, 2]) expect(sideOf(goes.tileOf(partner(slot)))).toBe(after[slot - 1]);
    expect(goes.avoidable()).toEqual([]);
  });

  /** Plays one wave of Reds out: every swing of a partner's, ticks after they came, and what each Red had left before it reached her. */
  function redsWave(partners: number, seed: number, user: Tile) {
    const fight = new Fight(partners, { start: 'phase-two-combat', seed, user: () => user });
    fight.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'reds' });
    const reds = () => fight.engine.getState().npcs.filter(({ npcTypeId }) => npcTypeId === VERZIK_MATOMENOS_NPC_ID);
    expect(fight.playUntil(() => reds().length > 0, 20)).toBe(true);
    const came = fight.tick;
    const west = reds()[0].id;
    const left = new Map<ActorId, number>();
    const swings: { since: number; by: ActorId; at: 'west' | 'east' | 'her'; left: number; together: number }[] = [];
    fight.playUntil(() => {
      const since = fight.tick - came;
      if (since < 40) for (const { id, hp } of reds()) left.set(id, hp);
      const made = fight.attacks().filter(({ sourceId }) => sourceId.startsWith('partner'));
      for (const { sourceId: by, targetId } of made) {
        const at = targetId === VERZIK_ACTOR_ID ? 'her' : targetId === west ? 'west' : 'east';
        const together = made.filter((swing) => swing.targetId === targetId).length;
        swings.push({ since, by, at, left: left.get(targetId) ?? 0, together });
      }
      return since === 43;
    }, 60);
    expect(fight.avoidable()).toEqual([]);
    return { swings, left: { west: left.get(west)!, east: [...left].find(([id]) => id !== west)![1] } };
  }

  it('in a duo, one sees the Red of its own side through and leaves the user theirs', () => {
    for (const seed of [1, 2]) {
      const { swings, left } = redsWave(1, seed, [28, 25]);
      const atRed = swings.filter(({ at }) => at !== 'her');
      expect(new Set(atRed.map(({ at }) => at))).toEqual(new Set(['east']));
      expect(left.east, `seed ${seed}`).toBeLessThanOrEqual(35);
      // Not once it is hardly worth it, and then only her.
      for (const swing of atRed) if (swing.since > 10) expect(swing.left).toBeGreaterThan(35);
      const back = swings.findIndex(({ at }) => at === 'her');
      expect(swings.slice(back).map(({ at }) => at)).toEqual(Array(swings.length - back).fill('her'));
      expect(swings.length - back).toBeGreaterThanOrEqual(4);
    }
  });

  it('one whose Red is dead goes back to her and leaves the other to an idle user', () => {
    const fight = new Fight(1, { start: 'phase-two-combat', seed: 1, user: () => [28, 25] });
    fight.engine.queueEncounterCommand({ encounter: 'verzik', type: 'jump-to-phase', phase: 'reds' });
    const reds = () =>
      fight.engine['worldState'].getNpcs().filter(({ npcTypeId }) => npcTypeId === VERZIK_MATOMENOS_NPC_ID);
    expect(fight.playUntil(() => reds().length > 0, 20)).toBe(true);
    const came = fight.tick;
    const [theirs, mine] = reds();
    mine.vitals.hp = 1;
    const at: ActorId[] = [];
    fight.playUntil(() => {
      if (fight.tick >= lastView(fight, 1).openFrom)
        at.push(...fight.attacks().flatMap(({ sourceId, targetId }) => (sourceId === ONE ? [targetId] : [])));
      return fight.tick === came + 38;
    }, 40);
    expect(reds()).toEqual([theirs]);
    expect(theirs.vitals.hp).toBeGreaterThan(35);
    expect(at.length).toBeGreaterThanOrEqual(5);
    expect(new Set(at)).toEqual(new Set([VERZIK_ACTOR_ID]));
  });

  it('four share them by their sides, and nobody swings at what the others will finish', () => {
    const { swings, left } = redsWave(4, 3, [32, 20]);
    for (const slot of [1, 2, 3, 4]) {
      const mine = swings.filter(({ by }) => by === partner(slot)).map(({ at }) => at);
      expect(new Set(mine).size, `partner ${slot}`).toBe(2);
      expect(mine.at(-1)).toBe('her');
    }
    for (const side of ['west', 'east'] as const) {
      const on = swings.filter(({ at }) => at === side);
      expect(new Set(on.map(({ by }) => by)).size).toBe(2);
      expect(left[side]).toBeLessThanOrEqual(35);
      // About 36 a swing.
      for (const { left: before, together } of on) expect(before).toBeGreaterThan((together - 1) * 36);
    }
  });

  it.each([1, 2])('one of %i poisons the Athanatos and goes back to its own weapon', (team) => {
    const fight = new Fight(team, { start: 'phase-two-combat', seed: 1 });
    fight.play(1);
    fight.encounter['phaseTwo']['hazards'].push({ kind: 'purple', tile: [27, 21], tick: 4 });
    const crab = () => fight.engine.getState().npcs.find(({ npcTypeId }) => npcTypeId === VERZIK_ATHANATOS_NPC_ID);
    const held = () => fight.engine.getState().partners?.map(({ equipment }) => equipment.weapon) ?? [];
    expect(fight.playUntil(() => crab() !== undefined, 6)).toBe(true);
    const wielders = new Set<number>();
    expect(
      fight.playUntil(() => {
        for (const [index, weapon] of held().entries()) if (weapon === DAGGER) wielders.add(index + 1);
        return crab() === undefined;
      }, 40),
    ).toBe(true);
    expect(wielders.size).toBe(1);
    fight.play(12);
    expect(new Set(held())).toEqual(new Set([SCYTHE]));
  });
});

describe('in Phase 3', () => {
  /** She picks partner 1 as she first may. */
  function tanked(team: number, options: FightOptions = {}): Fight {
    const fight = new Fight(team, { seed: 2, ...options });
    fight.play(5);
    fight.encounter['tank'] = ONE;
    return fight.play(1);
  }

  /** Up to a special of hers, thrown after her first four basics, which the partners only watch. */
  function upTo(name: (typeof SPECIALS)[number], thrown: (fight: Fight) => boolean, fight: Fight): Fight {
    fight.asleep = true;
    fight.play(7);
    makeDue(fight, name);
    expect(fight.playUntil(() => thrown(fight), 45)).toBe(true);
    fight.asleep = false;
    return fight;
  }

  it('the one she picks tanks her for as long as she likes, attacking and stepping back', () => {
    const fight = tanked(1, { mechanics: { verzikP3Specials: false } });
    const from = fight.tick;
    fight.playUntil(() => {
      expect(fight.her()?.combat.targetId, `on ${fight.tick}`).toBe(ONE);
      return false;
    }, 60);
    // Every five ticks, but for one lost to one of her turns.
    expect(fight.swings.filter(({ tick }) => tick > from).length).toBeGreaterThanOrEqual(11);
    expect(fight.melees()).toEqual([]);
    expect(fight.avoidable()).toEqual([]);
  });

  it('everyone but her tank stays beside her and swings on, whoever tanks, and lives through the tank’s slips', () => {
    // The user stands still, and takes every melee she makes.
    const fight = new Fight(2, { seed: 2, mechanics: { verzikP3Specials: false, verzikTargetsUser: true } });
    fight.play(20);
    // She is beside the one she is after.
    expect(distanceToHer(fight.tileOf(PLAYER_ACTOR_ID), lastView(fight, 1).her!)).toBe(1);
    const swings: Record<string, number[]> = { [ONE]: [], [TWO]: [] };
    let [turns, beside] = [0, 0];
    fight.playUntil(() => {
      const { turns: ahead, her } = fight.minds[0].views.at(-1)!;
      for (const { sourceId } of fight.attacks()) swings[sourceId]?.push(fight.tick);
      if (her === null || !ahead.includes(fight.tick + 1)) return false;
      turns += 2;
      for (const id of [ONE, TWO]) beside += Number(distanceToHer(fight.tileOf(id), her) === 1);
      return false;
    }, 60);
    expect(turns).toBeGreaterThan(14);
    expect(beside).toBe(turns);
    for (const ticks of Object.values(swings)) {
      expect(ticks.slice(1).map((tick, index) => tick - ticks[index])).toEqual(Array(ticks.length - 1).fill(5));
      expect(ticks.length).toBeGreaterThanOrEqual(11);
    }
    expect(fight.melees().length).toBeGreaterThan(3);
    expect(fight.engine.getState().partners?.every(({ alive }) => alive)).toBe(true);
    expect(fight.minds[0].views.every(({ tank }) => tank === null || tank === PLAYER_ACTOR_ID)).toBe(true);
  });

  it('leaves the pool nearest the user to them, even as they change their mind', () => {
    const pools: readonly Tile[] = [
      [20, 17],
      [40, 17],
      [22, 32],
      [44, 30],
    ];
    const at = (id: ActorId, tile: Tile) => ({ id, tile });
    const team = [at(ONE, [30, 20]), at(TWO, [34, 20]), at(THREE, [33, 31])];
    for (const user of pools) {
      const shared = poolsFor(pools, team, at(PLAYER_ACTOR_ID, [user[0] + 1, user[1] - 1]));
      expect(shared.get(PLAYER_ACTOR_ID)).toEqual(user);
      expect(new Set([...shared.values()].map(String)).size).toBe(4);
    }
    // With nobody else there, all are theirs.
    expect(new Set([...poolsFor(pools, team, null).values()].map(String)).size).toBe(3);
  });

  it('puts one player on each pool, wherever the user goes', () => {
    let blasts = 0;
    for (const seed of [1, 2, 3]) {
      let theirs: Tile | null = null;
      const fight = upTo(
        'yellows',
        ({ encounter }) => encounter['yellow'] !== null,
        new Fight(4, { seed, user: () => theirs }),
      );
      const { tiles, impactTick } = fight.encounter['yellow']!;
      const near = (tile: Tile) => [...tiles].sort((a, b) => distance(a, tile) - distance(b, tile));
      const user = fight.tileOf(PLAYER_ACTOR_ID);
      // First towards the nearest, then to another after all, while there is time for it.
      theirs = near(user)[0];
      fight.play(4);
      theirs =
        near(fight.tileOf(PLAYER_ACTOR_ID)).find((tile) => !sameTile(tile, theirs!) && distance(tile, theirs!) <= 14) ??
        theirs;
      fight.playUntil(() => fight.tick === impactTick - 1, 20);
      const held = [PLAYER_ACTOR_ID, ONE, TWO, THREE, partner(4)].map((id) => fight.tileOf(id));
      if (!sameTile(held[0], theirs)) continue;
      expect(new Set(held.map(String)), `seed ${seed}`).toEqual(new Set(tiles.map(String)));
      fight.play(2);
      expect(fight.blows().filter(({ source }) => source === 'Verzik power blast')).toEqual([]);
      blasts += 1;
    }
    expect(blasts).toBeGreaterThanOrEqual(3);
  });

  /** A green ball thrown as she would, at partner 1. */
  function balled(options: FightOptions): Fight {
    const fight = new Fight(3, { seed: 1, ...options });
    const { encounter } = fight;
    const thrown = encounter['throwGreenBall'].bind(encounter);
    vi.spyOn(encounter as unknown as { throwGreenBall: typeof thrown }, 'throwGreenBall').mockImplementationOnce(
      // Of the four she could throw it at, the user first.
      (her, ctx) => thrown(her, Object.create(ctx, { rollCombat: { value: () => 1.5 / 4 } })),
    );
    upTo('green', () => encounter['greenBall'] !== null, fight);
    expect(encounter['greenBall']?.recipientId).toBe(ONE);
    return fight;
  }

  it('one that can live through the green ball takes it away from everyone', () => {
    const fight = balled({});
    const { landTick } = fight.encounter['greenBall']!;
    expect(fight.playUntil(() => fight.tick === landTick - 1, 12)).toBe(true);
    for (const id of [PLAYER_ACTOR_ID, TWO, THREE]) {
      expect(distance(fight.tileOf(ONE), fight.tileOf(id))).toBeGreaterThan(GREEN_PASS_RANGE);
    }
    fight.play(3);
    expect(fight.blows().filter(({ source }) => source === 'Verzik green ball')).toEqual([]);
    expect(fight.blows()).toContainEqual(
      expect.objectContaining({ targetId: ONE, damage: 74, attackType: 'typeless' }),
    );
    expect(fight.engine.getState().partners?.[0].alive).toBe(true);
  });

  it('one that would die of it passes it on, to a partner and not the user', () => {
    const fight = balled({ hungry: { 1: 60 } });
    // Its scythe heals.
    fight.engine['worldState'].getPlayerById(ONE)!.vitals.hp = 60;
    const { landTick } = fight.encounter['greenBall']!;
    fight.playUntil(() => fight.tick === landTick, 12);
    expect([TWO, THREE]).toContain(fight.encounter['greenBall']?.recipientId);
    fight.play(1);
    expect(fight.engine.getState().partners?.[0].alive).toBe(true);
  });

  describe('on the web run', () => {
    const SOUTH: Tile = [32, 20];
    const WEST: Tile = [28, 24];
    const NORTH: Tile = [32, 28];
    const EAST: Tile = [36, 24];
    /** Ticks into her spin, and the middle of the side that every swing then is made from. */
    const SWINGS: readonly (readonly [since: number, tile: Tile])[] = [
      ...([
        [0, SOUTH],
        [6, WEST],
        [11, NORTH],
        [16, EAST],
        [21, SOUTH],
        [26, WEST],
      ] as const),
    ];
    const since = (fight: Fight): number => fight.tick - (fight.encounter['webStart'] ?? Number.POSITIVE_INFINITY);
    /** Plays the spin out: every swing at her a partner made, and each partner's tiles by ticks into the spin. */
    function spin(fight: Fight, slots: readonly number[]) {
      const swings = new Map(slots.map((slot) => [slot, [] as (readonly [number, Tile])[]]));
      const tiles = new Map<number, readonly Tile[]>();
      /** Who struck a web on someone. */
      const freeing: number[] = [];
      fight.playUntil(() => {
        const now = since(fight);
        if (now < 0) return false;
        tiles.set(
          now,
          slots.map((slot) => fight.tileOf(partner(slot))),
        );
        freeing.push(
          ...slots.filter((slot) =>
            fight
              .attacks()
              .some(({ sourceId, targetId }) => sourceId === partner(slot) && targetId.startsWith('verzik-web')),
          ),
        );
        for (const slot of slots) {
          expect(fight.encounter['players'].of(partner(slot)).boundWeb, `${slot} on +${now}`).toBeNull();
          if (
            fight
              .attacks()
              .some((swing) => swing.sourceId === partner(slot) && swing.targetId === VERZIK_PHASE_THREE_ID)
          ) {
            swings.get(slot)?.push([now, fight.tileOf(partner(slot))]);
          }
        }
        return now === 30;
      }, 80);
      expect(since(fight)).toBe(30);
      return { swings, tiles, freeing };
    }
    /** Makes the first web of her next volley, thrown at the user, land on `tile`. */
    function throwWebAt({ encounter }: Fight, tile: Tile): void {
      const thrown = encounter['throwWeb'].bind(encounter);
      const throws = encounter as unknown as { throwWeb: typeof thrown };
      vi.spyOn(throws, 'throwWeb').mockImplementationOnce((her, ctx) => {
        const [x, y] = ctx.world.getPlayerById(PLAYER_ACTOR_ID)!.position;
        const reached = Array.from({ length: 36 }, (_, at): [number, number] => [
          x - 3 + Math.floor(at / 6),
          y - 3 + (at % 6),
        ]).filter((to) => footprintDistance(her, to) > 0);
        const rolls = [(reached.findIndex((to) => sameTile(to, tile)) + 0.5) / reached.length];
        encounter['webTarget'] = PLAYER_ACTOR_ID;
        thrown(her, Object.create(ctx, { rollCombat: { value: () => rolls.pop() ?? 0 } }));
      });
    }
    /** A user who runs as the team does. */
    const runs = (tick: number, { encounter }: { encounter: Fight['encounter'] }): Tile =>
      encounter['webStart'] === null ? SOUTH : runTile(encounter['webStart'], tick);
    function withRunner(options: FightOptions): Fight {
      const fight: Fight = new Fight(4, { ...options, user: (tick) => runs(tick, fight) });
      return fight;
    }

    it.each([
      ['the start', '90'],
      // Every tornado reaches the south as her spin starts: there is no first swing. None catches up after that.
      ['the start, enraged', '19'],
    ])('four go round her as one from %s', (_, verzikWebsHp) => {
      const fight = withRunner({ start: 'webs', seed: 3, mechanics: { verzikWebsHp, verzikTargetsUser: true } });
      const { swings, tiles } = spin(fight, [1, 2, 3, 4]);
      const expected = verzikWebsHp === '19' ? SWINGS.slice(1) : SWINGS;
      for (const made of swings.values()) expect(made).toEqual(expected);
      for (const [now, held] of tiles) {
        // The tile a user who runs well is on.
        if (now > 0) expect(new Set(held.map(String)).size).toBe(1);
      }
      expect(fight.avoidable().filter(({ tick }) => tick > (fight.encounter['webStart'] ?? 0))).toEqual([]);
    });

    it('they are in the south in time in a fight, whatever the user does', () => {
      const fight = new Fight(3, { seed: 5, mechanics: { verzikTargetsUser: true } });
      let before: readonly string[] = [];
      // They wake well before she is on her way.
      fight.asleep = true;
      fight.play(30);
      fight.asleep = false;
      fight.playUntil(() => {
        if (since(fight) === 0) return true;
        before = [1, 2, 3].map((slot) => String(fight.tileOf(partner(slot))));
        return false;
      }, 90);
      expect(before).toEqual(Array(3).fill(String(SOUTH)));
      expect(fight.attacks()).toHaveLength(3);
      // The user is still standing there: whoever goes back to free them misses swings, and nobody else does.
      const { swings, freeing } = spin(fight, [1, 2, 3]);
      const missed = [...swings].filter(([, made]) => String(made) !== String(SWINGS.slice(1))).map(([slot]) => slot);
      expect(missed).toEqual([...new Set(freeing)]);
      expect(missed.length).toBeLessThanOrEqual(1);
    });

    it('one goes back for a user caught right behind them, and joins them again as they come round', () => {
      const fight: Fight = new Fight(4, {
        ...{ start: 'webs', seed: 5, mechanics: { verzikWebsHp: '90', verzikTargetsUser: true } },
        // They are slow to leave the west.
        user: (tick) => (tick - (fight.encounter['webStart'] ?? tick) === 7 ? null : runs(tick, fight)),
      });
      fight.playUntil(() => since(fight) === 4, 20);
      throwWebAt(fight, WEST);
      fight.play(3);
      expect(fight.encounter['players'].of(PLAYER_ACTOR_ID).boundWeb).not.toBeNull();
      const { swings } = spin(fight, [1, 2, 3, 4]);
      expect(swings.get(1)?.[0]).toEqual(SWINGS[4]);
      for (const slot of [2, 3, 4]) expect(swings.get(slot)).toEqual(SWINGS.slice(2));
      expect(fight.blows().filter(({ source }) => source === 'Verzik webs')).toEqual([]);
    });

    it('one who falls behind skips swings and joins them as they come round', () => {
      const fight = withRunner({ start: 'webs', seed: 2, mechanics: { verzikWebsHp: '90', verzikTargetsUser: true } });
      fight.playUntil(() => since(fight) === 4, 20);
      const late = fight.engine['worldState'].getPlayerById(TWO)!;
      [late.position, late.previousPosition] = [
        [40, 18],
        [40, 18],
      ];
      const { swings, tiles } = spin(fight, [1, 2, 3, 4]);
      expect(swings.get(1)).toEqual(SWINGS.slice(1));
      expect(swings.get(2)).toEqual(SWINGS.slice(3));
      for (const [now, held] of tiles) {
        if (now >= 14) expect(new Set(held.map(String)).size, `on +${now}`).toBe(1);
      }
      expect(fight.blows().filter(({ source }) => source === 'Verzik webs')).toEqual([]);
    });
  });

  it('no two go about on one tile', () => {
    const { minds } = new Fight(3, { seed: 2 }).play(30);
    let together = 0;
    let longest = 0;
    for (const index of minds[0].views.keys()) {
      const tiles = new Set(minds.map(({ views }) => String(views[index].self.tile)));
      together = tiles.size < minds.length ? together + 1 : 0;
      longest = Math.max(longest, together);
    }
    expect(longest).toBeLessThanOrEqual(3);
  });

  it('of two on one tile, the first keeps it and the other makes room', () => {
    const fight = new Fight(2, { seed: 3, mechanics: { verzikP3Specials: false, verzikTargetsUser: true } }).play(12);
    const [first, other] = [ONE, TWO].map((id) => fight.engine['worldState'].getPlayerById(id)!);
    const shared = fight.tileOf(ONE);
    [other.position, other.previousPosition] = [[...first.position], [...first.position]];
    // The first tick was decided before they stood there.
    fight.play(1);
    for (let n = 0; n < 6; n++) {
      fight.play(1);
      expect(fight.tileOf(ONE), `on ${fight.tick}`).toEqual(shared);
      expect(distance(fight.tileOf(TWO), shared), `on ${fight.tick}`).toBeGreaterThan(1);
    }
  });

  it('nobody drags a Nylocas onto another partner, and hardly ever onto a user who stands still', () => {
    let chased = 0;
    let onUser = 0;
    for (const seed of [1, 2, 4]) {
      const fight = upTo('nylocas', ({ encounter }) => encounter['nylocasTargets'].size > 0, new Fight(3, { seed }));
      const targets = () => [...fight.encounter['nylocasTargets'].values()];
      fight.play(30);
      chased += targets().length;
      const hit = fight.blows().filter(({ source }) => source === 'Verzik Nylocas');
      for (const { targetId } of hit) expect(targetId, `seed ${seed}`).toBe(PLAYER_ACTOR_ID);
      if (!targets().includes(PLAYER_ACTOR_ID)) onUser += hit.length;
    }
    expect(chased).toBeGreaterThan(5);
    expect(onUser).toBeLessThanOrEqual(1);
  });
});

describe('their gear', () => {
  it('is the Scythe set in the setup, with food for what they do not use', () => {
    const { equipment, inventory } = verzikMelee.loadout;
    expect(equipment.weapon).toBe(SCYTHE);
    expect(inventory).toHaveLength(28);
    expect(inventory.filter((item) => item?.id === 13441).length).toBeGreaterThanOrEqual(18);
  });
});
