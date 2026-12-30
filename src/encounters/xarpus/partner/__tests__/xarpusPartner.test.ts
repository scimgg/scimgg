import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clearResolvedArenaConfigs,
  getArenaAllowUnboundedFallback,
  getArenaConfig,
  setArenaConfig,
} from '../../../../core/constants';
import { isEncounterVisualEvent } from '../../../../core/events/encounterVisual';
import { viewWith } from '../../../../core/partners/__tests__/partnerFixtures';
import type { PartnerCertification } from '../../../../core/partners/judge';
import { observeTick, type PartnerTick } from '../../../../core/partners/observation';
import type { PartnerControllerInstance } from '../../../../core/partners/partner';
import { sameTile, type Tile } from '../../../../core/partners/view';
import type { PlayerInput } from '../../../../core/playerInput';
import { PLAYER_ACTOR_ID } from '../../../../core/players/playerIds';
import type { SimulationEngine } from '../../../../core/SimulationEngine';
import type { MechanicsConfig, SimulationState } from '../../../../types/simulation';
import { createPartnerEngine } from '../../../partnerFight';
import { requestedPartners } from '../../../partnerRoster';
import { isInQuadrant, isUnderXarpus, XARPUS_OPEN_TILES } from '../../arena';
import { XARPUS_KIND, XARPUS_LEAD_IN_TICKS, XARPUS_SPOTS, XARPUS_STARE_INTERVAL } from '../../constants';
import { XARPUS_BOUNCES_KEY, XARPUS_START_KEY } from '../../controls';
import type { XarpusEncounter } from '../../XarpusEncounter';
import { xarpusCertification } from '../certification';
import { chooseDrop, isDropLeft } from '../drops';
import { CLOSE_TILES, distance, ring, Walk } from '../floor';
import { xarpusGround } from '../ground';
import { xarpusMelee } from '../melee';
import { xarpusRanged } from '../ranged';
import { createXarpusObserver, type XarpusFacts, type XarpusPartnerView, xarpusFacts } from '../view';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => clearResolvedArenaConfigs());
afterEach(() => {
  clearResolvedArenaConfigs();
  setArenaConfig(arena, unbounded);
});

/** Hundreds of decisions, on a machine that may be busy with other suites. */
const WHOLE_FIGHT_MS = 60_000;
const ROLES = { m: xarpusMelee, r: xarpusRanged } as const;
type Letter = keyof typeof ROLES;

interface Mind {
  readonly views: XarpusPartnerView[];
  readonly inputs: (readonly PlayerInput[])[];
  readonly character: PartnerControllerInstance;
}

/**
 * Plays `letter`'s role and writes down all it was shown and did. Told to change what it is `shown`, it also decides on
 * each view after it went through JSON, which leaves only data: no engine, function or class.
 */
function mind(letter: Letter, shown?: (tick: PartnerTick) => PartnerTick): Mind {
  const views: XarpusPartnerView[] = [];
  const inputs: (readonly PlayerInput[])[] = [];
  const [observe, role] = [createXarpusObserver(), ROLES[letter].create()];
  const character: PartnerControllerInstance = {
    observe: (source) => {
      const tick = shown?.(source) ?? source;
      views.push(observe(observeTick(tick, views.at(-1) ?? null, xarpusFacts(tick))));
    },
    decide: () => {
      const view = views[views.length - 1];
      const decided = role.decide(shown ? (JSON.parse(JSON.stringify(view)) as XarpusPartnerView) : view);
      inputs.push(decided);
      return decided;
    },
  };
  return { views, inputs, character };
}

interface Options {
  readonly mechanics?: Readonly<Partial<MechanicsConfig>>;
  readonly encounterSeed?: number;
  readonly shown?: (tick: PartnerTick) => PartnerTick;
  /** Where the user goes, by tick. */
  readonly walks?: Readonly<Record<number, Tile>>;
}

/** `team`, a letter for each partner, beside a user who only walks where told. Every item bonus is zero, so nobody wins. */
function staged(team: string, seed: number, { mechanics, encounterSeed = seed, shown, walks = {} }: Options = {}) {
  const letters = [...team] as Letter[];
  const minds = letters.map((letter) => mind(letter, shown));
  const certification: PartnerCertification = {
    ...xarpusCertification,
    fight: (number, settings) => ({ ...xarpusCertification.fight(number, settings), seeds: { encounterSeed } }),
  };
  const engine = createPartnerEngine({
    ...{ certification, roleId: xarpusMelee.id, seed, itemStats: null },
    mechanics: { infiniteHealth: true, ...mechanics },
    partners: requestedPartners(
      XARPUS_KIND,
      letters.map((letter, index) => ({ slot: index + 1, roleId: ROLES[letter].id })),
    ).map((setup, index) => ({ ...setup, createController: () => minds[index].character })),
  });
  let target: Tile = engine.playerPosition;
  const states: SimulationState[] = [engine.getState()];
  /** Tiles acid was thrown at, by the tick it left: him first, then what splashed off. */
  const thrown = new Map<number, { readonly at: Tile; readonly from: Tile; readonly fromHim: boolean }[]>();
  const play = (ticks: number, each: (engine: SimulationEngine) => void = () => {}) => {
    for (let n = 0; n < ticks; n++) {
      target = walks[engine.currentTick + 1] ?? target;
      engine.advanceTick([target[0], target[1]]);
      states.push(engine.getState());
      const acid = engine.getLastTickEvents().flatMap((event) =>
        isEncounterVisualEvent(event)
          ? event.projectiles.flatMap(({ spotAnimId, target: to, startDelayCycles, sourcePosition: [x, y] }) =>
              spotAnimId === XARPUS_SPOTS.spit && to.kind === 'tile'
                ? // What splashes off a landing leaves half a tick later (`splatter`).
                  [
                    {
                      at: [to.position[0], to.position[1]] as Tile,
                      from: [Math.floor(x), Math.floor(y)] as Tile,
                      fromHim: startDelayCycles !== 15,
                    },
                  ]
                : [],
            )
          : [],
      );
      if (acid.length > 0) thrown.set(engine.currentTick, acid);
      each(engine);
    }
  };
  return { engine, minds, states, thrown, play };
}

/** Someone who never leaves a tile: nothing here reads where a path has been. */
const still = (tile: Tile) => ({ heldAfter: () => tile, passedOn: () => null });
const enrage = { [XARPUS_START_KEY]: 'enrage' } as const;

describe('what a partner counts', () => {
  // The user wanders under him and out again, so that turns are passed over.
  const walks: Options['walks'] = {
    14: [34, 34],
    40: [30, 30],
    56: [35, 36],
    66: [38, 31],
    90: [34, 35],
    110: [31, 40],
  };

  it(
    'is whom each spit and its splatters are for, and when he aims',
    () => {
      const { minds, states, thrown, play } = staged('mrr', 4, { walks });
      play(150);
      const { views } = minds[0];
      const tileOf = (tick: number, id: string): string => {
        const { playerPosition, partners = [] } = states[tick];
        return String(
          id === PLAYER_ACTOR_ID ? playerPosition : partners.find((partner) => partner.id === id)?.position,
        );
      };
      const targets = new Set<string>();
      let [aims, splattered] = [0, 0];
      for (const [tick, acid] of thrown) {
        const spit = acid.find(({ fromHim }) => fromHim);
        if (spit === undefined) continue;
        // He aims a tick before he spits, at tiles held as that tick begins; the last view before it had nobody move since.
        const [next] = views[tick - 2].spits;
        expect(next.aimsOn, `spit on ${tick}`).toBe(tick - 1);
        expect(String(spit.at), `spit on ${tick}`).toBe(tileOf(tick - 2, next.at[0]));
        targets.add(next.at[0]);
        aims += 1;
        // Every splatter off its landing goes to one of the next, or, with none left, anywhere.
        const lands = [...thrown].find(
          ([left, off]) => left > tick && off.some(({ fromHim, from }) => !fromHim && sameTile(from, spit.at)),
        );
        const wanted = next.at.slice(1).map((id) => tileOf(tick - 2, id));
        if (lands === undefined || wanted.length < 2 || wanted.every((tile) => tile === String(spit.at))) continue;
        for (const { at, from } of lands[1])
          if (sameTile(from, spit.at)) expect(wanted, `after ${tick}`).toContain(String(at));
        splattered += 1;
      }
      expect(aims).toBeGreaterThan(30);
      expect(splattered).toBeGreaterThan(8);
      expect(targets.size).toBe(4);
      // And nothing is expected that does not come.
      for (const { spits } of views.slice(0, 140)) {
        for (const { aimsOn } of spits) expect(thrown.get(aimsOn + 1)?.some(({ fromHim }) => fromHim)).toBe(true);
      }
    },
    WHOLE_FIGHT_MS,
  );

  it(
    'is where and when acid can land, on time or late, and no longer',
    () => {
      let [onTime, late] = [0, 0];
      // One alone leaves him with nothing queued behind his spit now and then, which is what makes it late.
      for (const team of ['r', 'mr']) {
        const { minds, engine, play } = staged(team, 1);
        const splashes = new Map<number, string[]>();
        play(120, () => {
          const landed = engine
            .getLastTickEvents()
            .flatMap((event) =>
              isEncounterVisualEvent(event)
                ? event.graphics.flatMap(({ spotAnimId, target }) =>
                    spotAnimId === XARPUS_SPOTS.splash && target.kind === 'tile'
                      ? [String(target.position.slice(0, 2))]
                      : [],
                  )
                : [],
            );
          splashes.set(engine.currentTick, landed);
        });
        for (const { tick, acid } of minds[0].views.slice(0, -1)) {
          const landed = splashes.get(tick + 1) ?? [];
          for (const tile of landed) {
            const expected = acid.filter((flying) => String(flying.tile) === tile);
            expect(
              expected.some(({ from, until }) => from <= tick + 1 && until >= tick + 1),
              `${tile} on ${tick + 1}`,
            ).toBe(true);
          }
          for (const { tile, until } of acid) {
            // Still in the air on its last tick: it was late.
            if (until === tick + 1) expect(landed).toContain(String(tile));
          }
          onTime += acid.filter(
            ({ tile, from, until }) => from === tick + 1 && until === tick + 2 && landed.includes(String(tile)),
          ).length;
          late += acid.filter(({ until }) => until === tick + 1).length;
        }
      }
      expect(onTime).toBeGreaterThan(10);
      expect(late).toBeGreaterThan(3);
    },
    WHOLE_FIGHT_MS,
  );

  it('is each acid on its own, when two are due on one tile', () => {
    const observe = createXarpusObserver();
    const shown = (tick: number, facts: Partial<XarpusFacts> = {}) =>
      observe({
        ...{ ...viewWith({}, []), tick, attacks: [] },
        facts: {
          ...{ stage: 2, stare: null, pools: [], thrown: [], splashed: [], poisoned: [] },
          ...{ splatters: true, jumpedOn: null, shooting: [], ...facts },
        },
      }).acid.map(({ from, until }) => [from, until]);
    const tile: Tile = [30, 30];
    shown(100, { thrown: [{ tile, lands: 104 }] });
    shown(101, { thrown: [{ tile, lands: 104 }] });
    shown(102, { thrown: [{ tile, lands: 105 }] });
    // One of the two due on 104 is late; on 105 the splash is its, and the third is late in turn.
    expect(shown(104, { splashed: [tile] })).toEqual([
      [105, 105],
      [105, 106],
    ]);
    expect(shown(105, { splashed: [tile] })).toEqual([[106, 106]]);
    expect(shown(106, { splashed: [tile] })).toEqual([]);
  });

  it.each([
    ['poison, after he has aimed at it', true],
    ['acid, before he aims', false],
  ])('is whose turn it is after a partner dies on the tick he aims, to %s', (_how, poison) => {
    const { engine, minds, states, thrown, play } = staged('rrr', 2);
    // He aims at the user on 16, and on 20 it is the first partner's turn.
    play(18);
    const actor = engine['worldState'].getPlayerById('partner:1')!;
    // The hit lands on the tick after the counter steps.
    if (poison) actor.poisonState = { ...actor.poisonState, poisonVarp: 10, poisonTickCounter: 1 };
    play(1);
    actor.vitals = { ...actor.vitals, hp: 1 };
    actor.inventory = actor.inventory.map(() => null);
    if (!poison) {
      (engine['encounter'] as XarpusEncounter)['hits'].push({
        tick: 20,
        damage: { targetId: 'partner:1', source: 'Xarpus acid pool', attackType: 'typeless', baseDamage: 99 },
      });
    }
    play(1);
    expect(engine.getState().partners?.[0].alive).toBe(false);
    play(25);
    const { views } = minds[1];
    const next = views.find(({ tick }) => tick === 20)!.spits.map(({ at }) => at[0]);
    expect(next).toEqual(poison ? ['partner:2', 'partner:3'] : ['partner:3', PLAYER_ACTOR_ID]);
    for (const tick of [25, 29, 33, 37, 41]) {
      const { playerPosition, partners = [] } = states[tick - 2];
      const [target] = views.find((view) => view.tick === tick - 2)!.spits[0].at;
      const held = target === PLAYER_ACTOR_ID ? playerPosition : partners.find(({ id }) => id === target)?.position;
      expect(String(thrown.get(tick)?.find(({ fromHim }) => fromHim)?.at), `spit on ${tick}`).toBe(String(held));
    }
  });

  it('is when he turns, and never where to', () => {
    const { minds, play } = staged('r', 3, { mechanics: enrage });
    play(80);
    const { views } = minds[0];
    let turns = 0;
    for (const [index, view] of views.slice(1).entries()) {
      const before = views[index];
      if (view.stare === before.stare) continue;
      expect(before.turnsOn).toBe(view.tick);
      expect(before.tick).toBeGreaterThanOrEqual(XARPUS_LEAD_IN_TICKS);
      turns += 1;
    }
    expect(turns).toBe(Math.floor((80 - XARPUS_LEAD_IN_TICKS) / XARPUS_STARE_INTERVAL));
  });

  it('starts over with a practice jump', () => {
    const { engine, minds, play } = staged('mr', 5);
    play(60);
    const jump = (phase: 'base' | 'enrage') =>
      engine.applyAction({
        type: 'encounterCommand',
        command: { encounter: XARPUS_KIND, type: 'jump-to-phase', phase },
      });
    expect(minds[0].views.at(-1)?.pools.length).toBeGreaterThan(5);
    jump('enrage');
    play(1);
    expect(minds[0].views.at(-1)).toMatchObject({ pools: [], acid: [], spits: [], stare: null, turnsOn: null });
    play(30);
    expect(minds[0].views.at(-1)).toMatchObject({ stage: 3, spits: [] });
    jump('base');
    play(1);
    expect(minds[0].views.at(-1)).toMatchObject({ acid: [], spits: [], stare: null, turnsOn: null });
    play(20);
    // The user is first again.
    const first = minds[0].views.find(({ tick, spits }) => tick > 92 && spits.length > 0);
    expect(first?.spits[0].at[0]).toBe(PLAYER_ACTOR_ID);
  });
});

describe('what it expects of a tile', () => {
  it(
    'is what the fight then does there',
    () => {
      const seen = { pool: 0, crossed: 0, splash: 0, under: 0 };
      for (const seed of [1, 2, 3]) {
        // Somebody who runs about without a thought, over pools and under him, in the first partner's place.
        const wanderer: Tile[] = Array.from({ length: 60 }, (_, n) => {
          const [x, y] = XARPUS_OPEN_TILES[(n * 67 + seed * 31) % XARPUS_OPEN_TILES.length];
          return n % 5 === 0 ? [34, 35] : [x, y];
        });
        const run = staged('m', seed);
        const { minds, engine, play } = run;
        minds[0].character.decide = () => [{ kind: 'walk', to: wanderer[Math.floor(engine.currentTick / 4) % 60] }];
        // Nothing here kills it.
        play(1);
        const actor = engine['worldState'].getPlayerById('partner:1')!;
        play(160, () => {
          actor.vitals = { ...actor.vitals, hp: 99 };
        });
        const { views } = minds[0];
        const history = engine.getState().damageHistory;
        const hitsOn = (tick: number, source: string) =>
          history.filter((hit) => hit.tick === tick && hit.targetId === 'partner:1' && hit.source === source).length;
        for (const view of views.slice(2, 158)) {
          const { tick, self } = view;
          const plan = xarpusGround(view, { distaste: () => 0, wades: [] });
          const outcome = plan.outcome(tick + 1, self.tile, still(self.tile));
          const landing = view.acid.filter(({ from, tile }) => from <= tick + 1 && distance(tile, self.tile) <= 1);
          const splashes = hitsOn(tick + 1, 'Xarpus acid splash');
          // What falls on it shows a tick later, as a pool's hits do, those of the tiles run across among them.
          const droppings = hitsOn(tick + 2, 'Under Xarpus');
          expect(droppings > 0, `droppings on ${tick + 1}`).toBe(
            isUnderXarpus([self.tile[0], self.tile[1]]) &&
              view.droppingsFrom !== null &&
              tick + 1 >= view.droppingsFrom,
          );
          expect(splashes).toBeLessThanOrEqual(landing.length);
          const path = run.states[tick].partners![0].movementPath;
          const run_ = path.filter((through) => !sameTile(through, self.tile));
          const crossed = run_.filter((through) => {
            const before = xarpusGround(views[view.tick - 1], { distaste: () => 0, wades: [] });
            return before.crossing!(tick, through) !== null;
          }).length;
          const pools = hitsOn(tick + 2, 'Xarpus acid pool');
          const onPool = view.pools.some((pool) => sameTile(pool, self.tile));
          if (landing.length === 0) {
            expect(pools, `pools on ${tick + 1}`).toBe(crossed + Number(onPool));
            expect(outcome?.hits ?? 0, `on ${tick + 1}`).toBe(Number(onPool) + droppings);
          } else {
            expect(outcome?.hits ?? 0).toBeGreaterThanOrEqual(splashes + droppings);
          }
          seen.pool += Number(onPool);
          seen.crossed += crossed;
          seen.splash += splashes;
          seen.under += droppings;
        }
      }
      for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(5);
    },
    WHOLE_FIGHT_MS,
  );

  it('allows an attack only where he cannot strike back, whichever way he turns next', () => {
    const { minds, play } = staged('r', 3, { mechanics: enrage });
    play(40);
    const { views } = minds[0];
    const mayAttack = (view: XarpusPartnerView, tick: number, tile: Tile) =>
      xarpusGround(view, { distaste: () => 0, wades: [] }).mayAttack?.(tick, tile);
    const early = views.find(({ stage }) => stage === 3)!;
    const staring = views.find(({ stare }) => stare !== null)!;
    const stare = staring.stare!;
    for (const [x, y] of XARPUS_OPEN_TILES) {
      const tile: Tile = [x, y];
      const watched = isInQuadrant([x, y], stare);
      // Until he first looks anywhere, and until he next turns, what he does is known.
      expect(mayAttack(early, early.turnsOn! - 1, tile)).toBe(true);
      expect(mayAttack(early, early.turnsOn!, tile)).toBe(false);
      expect(mayAttack(staring, staring.turnsOn! - 1, tile)).toBe(!watched);
      const others = (['nw', 'ne', 'sw', 'se'] as const).filter((quadrant) => quadrant !== stare);
      expect(mayAttack(staring, staring.turnsOn!, tile)).toBe(
        !others.some((quadrant) => isInQuadrant([x, y], quadrant)),
      );
    }
    expect(mayAttack({ ...staring, turnsOn: null }, 0, [34, 38])).toBeUndefined();
  });
});

describe('where the partners take his spits', () => {
  const standing = (id: string, tile: Tile) => ({ id, tile });
  const floor = {
    taken: [],
    due: [],
    members: [standing('partner:1', [34, 38]), standing('partner:2', [38, 41])],
    others: [],
    user: standing(PLAYER_ACTOR_ID, [34, 32]),
    shooting: ['partner:2'],
  } as const;

  it('is one tile, off the user, off the tiles beside him and one run from them', () => {
    const drop = chooseDrop(floor)!;
    expect(distance(drop, floor.user.tile)).toBeGreaterThanOrEqual(3);
    expect(ring(drop)).toBeGreaterThan(4);
    expect(new Walk(CLOSE_TILES, []).from(drop)).toBe(2);
  });

  it('is in the back rows when only bows are among them', () => {
    expect(ring(chooseDrop({ ...floor, members: [floor.members[1]] })!)).toBeGreaterThanOrEqual(6);
  });

  it('is twice the same where the first acid only lands once they have left', () => {
    const first = chooseDrop(floor)!;
    // Beside the one they would otherwise pick, and no nearer.
    const other = XARPUS_OPEN_TILES.map(([x, y]): Tile => [x, y]).find(
      (tile) => ring(tile) === ring(first) && distance(tile, first) === 1 && isDropLeft(tile, floor),
    )!;
    expect(chooseDrop({ ...floor, due: [other] })).toEqual(other);
    expect(chooseDrop({ ...floor, taken: [other] })).not.toEqual(other);
  });

  it('is never on a pool or too near a user who has come over', () => {
    const drop = chooseDrop(floor)!;
    expect(isDropLeft(drop, floor)).toBe(true);
    expect(isDropLeft(drop, { ...floor, taken: [drop] })).toBe(false);
    expect(isDropLeft(drop, { ...floor, user: standing(PLAYER_ACTOR_ID, [drop[0] - 2, drop[1]]) })).toBe(false);
    expect(chooseDrop({ ...floor, taken: XARPUS_OPEN_TILES })).toBeNull();
  });

  it(
    'is where they all are as he aims, so that they leave one pool between them',
    () => {
      const { minds, thrown, states, play } = staged('mrmr', 2);
      play(130);
      let shared = 0;
      for (const view of minds[0].views.slice(0, 128)) {
        const [spit] = view.spits;
        if (spit === undefined || spit.aimsOn !== view.tick + 1) continue;
        const members = view.spits[0].at.filter((id) => id !== PLAYER_ACTOR_ID);
        const tiles = new Set(
          states[view.tick].partners!.filter(({ id }) => members.includes(id)).map(({ position }) => String(position)),
        );
        // Acid at random on the tile they had agreed on can leave too little time for another.
        const agreed = minds[0].views[view.tick - 3].spits.find(({ aimsOn }) => aimsOn === spit.aimsOn)?.drop;
        if (String(agreed) !== String(spit.drop)) continue;
        expect([...tiles], `aimed on ${spit.aimsOn}`).toEqual([String(spit.drop)]);
        shared += 1;
      }
      expect(shared).toBeGreaterThan(25);
      // Nothing splashed off a spit at them but what was for the user.
      expect(thrown.size).toBeGreaterThan(25);
      for (const { views } of minds) {
        for (const { tick, spits } of views) {
          expect(spits.map(({ drop }) => drop)).toEqual(
            minds[0].views[tick - views[0].tick].spits.map(({ drop }) => drop),
          );
        }
      }
    },
    WHOLE_FIGHT_MS,
  );
});

describe('what no partner is told', () => {
  it(
    'is what an encounter seed holds: how many splatters come, where, and where he looks next',
    () => {
      const play = (encounterSeed: number, mechanics: Options['mechanics'], ticks: number) => {
        const run = staged('mr', 6, { encounterSeed, mechanics });
        run.play(ticks);
        return run;
      };
      /** The first tick two fights look different on: everything decided before it must be the same. */
      const parted = (a: ReturnType<typeof play>, b: ReturnType<typeof play>): number => {
        const [mine, other] = [a.minds[0].views, b.minds[0].views].map((views) =>
          views.map((view) => JSON.stringify(view)),
        );
        const index = mine.findIndex((view, at) => view !== other[at]);
        expect(index).toBeGreaterThan(0);
        for (const at of a.minds.keys()) {
          expect(a.minds[at].inputs.slice(0, index)).toEqual(b.minds[at].inputs.slice(0, index));
        }
        return a.minds[0].views[index].tick;
      };
      const spitting = [1, 2].map((seed) => play(seed, {}, 60));
      for (const other of spitting.slice(1)) {
        const tick = parted(spitting[0], other);
        const splatters = ({ thrown }: ReturnType<typeof play>) =>
          (thrown.get(tick) ?? []).filter(({ fromHim }) => !fromHim).map(({ at }) => String(at));
        expect(splatters(spitting[0])).not.toEqual(splatters(other));
      }
      const staring = [1, 2].map((seed) => play(seed, enrage, 60));
      const turns = staring.slice(1).map((other) => parted(staring[0], other));
      for (const tick of turns) {
        expect((tick - XARPUS_LEAD_IN_TICKS) % XARPUS_STARE_INTERVAL).toBe(0);
      }
    },
    WHOLE_FIGHT_MS,
  );

  it(
    'moves no decision when it is made up, and nor does deciding on plain data',
    () => {
      const mislead = (source: PartnerTick): PartnerTick => {
        const { state } = source;
        return {
          ...source,
          state: {
            ...state,
            npcs: state.npcs.map((npc) => (npc.hp > 1 ? { ...npc, hp: 1 } : npc)),
            pendingHits: [],
            partners: state.partners?.map((partner) => ({
              ...partner,
              hp: 1,
              attackTarget: 'nobody',
              activePrayer: null,
            })),
          } as typeof state,
        };
      };
      for (const mechanics of [{}, enrage]) {
        const [honest, misled] = [undefined, mislead].map((shown) => {
          const run = staged('mr', 8, { mechanics, ...(shown === undefined ? {} : { shown }) });
          run.play(50);
          return run.minds.map(({ inputs, views }) => ({ inputs, views: JSON.stringify(views) }));
        });
        expect(misled).toEqual(honest);
        expect(honest.flatMap(({ inputs }) => inputs.flat()).length).toBeGreaterThan(20);
      }
    },
    WHOLE_FIGHT_MS,
  );
});

describe('beside a user who stands still', () => {
  it.each(['m', 'r', 'mmrr'])(
    '%s keep out of everything he does',
    (team) => {
      for (const start of ['base', 'enrage']) {
        const { engine, minds, play } = staged(team, 9, { mechanics: { [XARPUS_START_KEY]: start } });
        play(start === 'base' ? 110 : 90);
        const state = engine.getState();
        for (const [index, { inputs }] of minds.entries()) {
          const id = `partner:${index + 1}`;
          const hurt = state.damageHistory.filter(({ targetId, source }) => targetId === id && source !== 'SelfDamage');
          expect(hurt, `${id}, ${start}`).toEqual([]);
          expect(state.partners?.[index].alive).toBe(true);
          expect(inputs.length).toBeGreaterThan(80);
        }
        // And they fight: each has swung or shot most of the times it could.
        const attacks = new Map<string, number>();
        for (const { sourceId } of state.damageHistory) {
          if (sourceId !== undefined) attacks.set(sourceId, (attacks.get(sourceId) ?? 0) + 1);
        }
        for (const index of minds.keys()) expect(attacks.get(`partner:${index + 1}`) ?? 0).toBeGreaterThan(8);
      }
    },
    WHOLE_FIGHT_MS,
  );

  it('with the bounces off, only whoever his spit is for goes to meet it', () => {
    const { minds, play } = staged('rr', 3, { mechanics: { [XARPUS_BOUNCES_KEY]: false } });
    play(80);
    for (const { spits } of minds[0].views) for (const { at } of spits) expect(at).toHaveLength(1);
  });
});
