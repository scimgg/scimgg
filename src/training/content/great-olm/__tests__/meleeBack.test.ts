// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { PrayerType } from '../../../../types/simulation';
import {
  examplePlayed,
  follow,
  PROOF_TIMEOUT_MS,
  play,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import { loadItemStats, plainEngineFor } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Sample, TakeInput, Tech, TickInput } from '../../../model';
import { retainSample } from '../../../sample';
import { beforeTick, resolvedTeaching, variationName, variationsOf, walkTo } from '../../../tech';
import {
  clawSpecial,
  handDefeated,
  headAttacked,
  headTurned,
  OLM_ACTS_EVERY,
  type OlmWall,
  olm,
  olmCount,
  playerAttack,
} from '../binding';
import { pendingBurst, shownPortal } from '../drills';
import meleeRecover from '../melee-recover.tech';
import { BACK_WITHIN, BACK_WORLDS, type BackCase, endsOn, opensOn } from '../meleeBack';
import { ATTACK, FIRST_LAP_TICK, LAP_TICKS, lapEnds, quietUntil, routeInputs, WALLS } from '../meleeCycle';
import { specialTile, standardTile } from '../standardTiles';
import { hitsOnPlayer, idleFrom, standsOn, standsStill } from './olmProof';

/**
 * Getting back in step with Olm, as `olm-melee-recover` teaches it: its worlds, and its two rules played on the
 * engine by a learner who knows nothing else, out of laps one, two and three of his actions late and out of every
 * tick of a lap after every kind of slip. No recording shows either way back, so this is its evidence.
 */
setUpProofEngine();

const WORLDS = variationsOf(meleeRecover).map((world, index) => ({ ...BACK_WORLDS[index], world }));
const proofOf = ({ name, world }: (typeof WORLDS)[number]) => ({ name, world, example: [] });

describe('the worlds of "Get back into the cycle"', () => {
  it('are both cases on each wall, told apart by nothing a learner sees in practice', () => {
    expect(WORLDS.map(({ world }) => variationName(world))).toEqual([
      'East wall, hit twice',
      'East wall, claw special',
      'West wall, hit twice',
      'West wall, claw special',
    ]);
    for (const wall of WALLS) {
      const floors = WORLDS.filter((each) => each.wall === wall).map(({ world }) => [world.places, world.placeLabels]);
      expect(floors[1]).toEqual(floors[0]);
    }
    // Guided and Drill say the lesson's own words, which hold for both (`TrainingSessionView.practiceTeaching`).
    const said = Object.values(meleeRecover.teaching!).join(' ');
    expect(said).toMatch(/hits you twice.*skip a hit.*claw special.*next attack/);
    for (const [index, { case: each }] of WORLDS.entries()) {
      expect(resolvedTeaching(meleeRecover, index).focus).toMatch(
        each === 'twice' ? /hits you twice/ : /uses his claw special/,
      );
    }
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the fights of "Get back into the cycle"', () => {
  it.each(
    WORLDS,
  )('$name: opens standing still at the hand, with nothing on its way and his first attack to come', async ({
    world,
    case: each,
  }) => {
    const samples = idleFrom(world, await loadItemStats(), 5);
    const [opening, first] = samples;
    expect([opening.tick, first.tick]).toEqual([opensOn(each) - 1, opensOn(each)]);
    expect(standsOn(opening, 'Thumb')).toBe(true);
    expect(standsStill(opening)).toBe(true);
    expect(opening.events.filter(({ type }) => type === 'hitsplat_spawned')).toEqual([]);
    expect(opening.state.activePrayer).toBe(PrayerType.ProtectMagic);
    // What lands first is from the attack the lesson is about.
    expect(headAttacked(opening)).toBe(false);
    expect(headAttacked(first)).toBe(true);
    expect(hitsOnPlayer(samples).filter((tick) => tick <= first.tick)).toEqual([]);
  });

  it.each(WORLDS)('$name: every swing of its example damages the hand, and he acts as it says', (each) => {
    const { samples, passed } = play(
      proofOf(each),
      opensOn(each.case) + endsOn(each.case),
      scripted(examplePlayed(each.world)),
    );
    expect(passed).toBe(true);
    const at = (matches: (sample: Sample) => boolean) =>
      samples.filter(matches).map(({ tick }) => tick - opensOn(each.case));
    const expected: Record<BackCase, unknown> = {
      twice: { attacks: [0, 4, 16, 28], specials: [], turns: [8, 12, 20, 24], swings: [1, 5, 9, 13, 17, 21, 25, 29] },
      special: { attacks: [0, 8, 24], specials: [4], turns: [16, 20], swings: [1, 5, 9, 13, 17, 21, 25] },
    };
    const swings = at((sample) => playerAttack(sample, 'melee', 'melee'));
    expect({
      attacks: at(headAttacked),
      specials: at((sample) => clawSpecial(sample) !== null),
      turns: at((sample) => headTurned(sample) !== null),
      swings,
    }).toEqual(expected[each.case]);
    const health = (tick: number) =>
      samples
        .find((sample) => sample.tick === opensOn(each.case) + tick)
        ?.state.npcs.find(({ id }) => id === 'olm-left-claw')?.hp;
    for (const swing of swings.filter((tick) => tick < endsOn(each.case))) {
      expect(health(swing + 1), `swing on ${swing}`).toBeLessThan(health(swing)!);
    }
  });

  it.each(WORLDS)('$name: is what Guided asks: following it alone passes', (each) => {
    const opens = opensOn(each.case);
    const { passed, said } = follow(proofOf(each), [], opens - 1, opens + BACK_WITHIN + 1);
    expect({ passed, said }).toEqual({ passed: true, said: [] });
  });
});

/* ------------------------------------------------------------------------------------------------
 * The rule alone.
 * --------------------------------------------------------------------------------------------- */

interface Learner {
  readonly wall: OlmWall;
  readonly seed: number;
  readonly itemStats: ObjTypeLoader | null;
  /** Clicks made for them before `from`; from there on their own. */
  readonly played: readonly TickInput[];
  readonly from: number;
  /** They have lost the lap and go back to the start; else they are on their way there. */
  readonly lost?: true;
  /** What they do about a claw special at the hand: the lesson's rule, or nothing but count it as a hit. */
  readonly special?: 'hit';
}
interface Fight {
  /** Ticks from `from` to the end of the first lap on time that another one follows; null when none came. */
  readonly back: number | null;
  /** Laps after which they did something about it. */
  readonly fixes: number;
  readonly died: boolean;
}

/**
 * A learner of the 4:1 who goes by what they see and counts nothing: at the start they click the hand as he acts,
 * at the hand as he attacks, and on Turn Olm just before he acts, as the lap's lessons have it. To that they add
 * the two rules and nothing else. Written out here, not read from the lesson's route.
 */
function playRule({ wall, seed, itemStats, played, from, lost, special }: Learner): Fight {
  const situation = olm.methodSituation({ wall, style: 'melee', seed, throughTick: 1 });
  const lesson = { id: 'olm-melee-rule', situation } as unknown as Tech;
  const driver = new TrainingDriver(plainEngineFor(lesson, itemStats));
  let sample = retainSample(driver.applySituation(lesson).sample);
  const START = standardTile(wall, 'Pinky');
  const HAND = standardTile(wall, 'Thumb');
  const TURN = standardTile(wall, 'Mage Mid / Turn');
  const on = (tile: readonly number[]) => `${sample.state.playerPosition}` === `${tile}`;

  let doing: 'to start' | 'opening' | 'at hand' | 'swinging' | 'to turn' | 'turning' | 'portal' = 'to start';
  let hits = 0;
  let swings = 0;
  let wanted = 2;
  let fixes = 0;
  let stepOff = -1;

  const decide = (): TakeInput | null => {
    const hit = headAttacked(sample);
    const cast = clawSpecial(sample) !== null;
    const swung = playerAttack(sample, 'melee');
    const portal = shownPortal(sample);
    if (portal !== null) {
      doing = 'portal';
      return on([portal.x, portal.y]) ? null : walkTo([portal.x, portal.y]);
    }
    if (doing === 'portal') {
      doing = 'to start';
      wanted = 2;
      return walkTo(START);
    }
    if (doing === 'to start') {
      if (!on(START) || (!hit && !cast && headTurned(sample) === null)) return null;
      doing = 'opening';
      return ATTACK;
    }
    if (doing === 'opening') {
      if (!swung) return null;
      doing = 'at hand';
      hits = 0;
      return walkTo(HAND);
    }
    if (doing === 'at hand' || doing === 'swinging' || (doing === 'to turn' && !on(TURN))) {
      if (cast && special === undefined && doing !== 'to turn') {
        // Claw special at the hand: his next attack starts a new lap.
        fixes += 1;
        hits = 0;
        wanted = 2;
        doing = 'at hand';
        if (pendingBurst(sample) !== null) stepOff = sample.tick + 1;
        return null;
      }
      if (hit || cast) hits += 1;
      if (sample.tick === stepOff) return walkTo(specialTile(wall, 'stepOff'));
      if (doing === 'to turn') return null;
      if (doing === 'at hand') {
        if (!hit) return null;
        doing = 'swinging';
        swings = 0;
        return ATTACK;
      }
      if (!swung || ++swings < wanted) return null;
      doing = 'to turn';
      return walkTo(TURN);
    }
    if (doing === 'to turn') {
      if (olmCount(sample) !== OLM_ACTS_EVERY - 1) return null;
      doing = 'turning';
      return ATTACK;
    }
    if (!swung) return null;
    // Hit twice before Turn Olm: one swing next lap.
    wanted = hits > 1 ? 1 : 2;
    if (hits > 1) fixes += 1;
    doing = 'to start';
    return walkTo(START);
  };

  const ends: { tick: number; fixes: number }[] = [];
  for (let tick = 2; tick <= from + 110; tick++) {
    if (handDefeated(sample, 'melee')) return { back: null, fixes, died: true };
    if (tick < from) {
      for (const input of played) if (input.beforeTick === tick) driver.apply(input.input);
    } else {
      const click = tick === from && lost ? walkTo(START) : decide();
      if (click !== null) driver.apply(click);
    }
    // Read before it is retained, which drops where the learner has been.
    const advanced = driver.advance()!;
    const ended = lapEnds.matches(advanced);
    sample = retainSample(advanced);
    if (tick < from || !ended) continue;
    const before = ends.find((end) => end.tick === tick - LAP_TICKS);
    if (before !== undefined) return { back: before.tick - from, fixes: before.fixes, died: false };
    ends.push({ tick, fixes });
  }
  return { back: null, fixes, died: false };
}

/** The route's first lap, moved to start on `start`. */
const lapFrom = (wall: OlmWall, start: number) =>
  routeInputs(wall, 1)
    .filter((input) => input.beforeTick > FIRST_LAP_TICK)
    .map((input) => ({ ...input, beforeTick: input.beforeTick + start - FIRST_LAP_TICK }));

/** A whole lap played `late` of his actions behind him, on each wall and through each of his three specials. */
function lateLaps(late: number, itemStats: ObjTypeLoader | null, own: Partial<Learner> = {}): Fight[] {
  return WALLS.flatMap((wall) =>
    [0, 1, 2].flatMap((special) => {
      const from = FIRST_LAP_TICK + special * LAP_TICKS;
      const start = from + late * OLM_ACTS_EVERY;
      const played = [...quietUntil(wall, from), ...lapFrom(wall, start)];
      return Array.from({ length: 10 }, (_, index) =>
        playRule({ wall, seed: index + 1, itemStats, played, from: start + LAP_TICKS, ...own }),
      );
    }),
  );
}

/** Every slip on every tick of a clean lap: nothing, the hand, past the middle or far beyond it; noticed three ticks on. */
function everySlip(itemStats: ObjTypeLoader | null): Fight[] {
  return WALLS.flatMap((wall) => {
    const start = FIRST_LAP_TICK + LAP_TICKS;
    const slips = [
      null,
      ATTACK,
      walkTo(standardTile(wall, 'Mage Mid / Turn')),
      walkTo(wall === 'east' ? [37, 51] : [28, 36]),
    ];
    return [1, 2, 3].flatMap((seed) =>
      Array.from({ length: LAP_TICKS }, (_, index) => start + 1 + index).flatMap((on) =>
        slips.map((click) => {
          const played = [...quietUntil(wall, start), ...lapFrom(wall, start)].filter((input) => input.beforeTick < on);
          return playRule({
            wall,
            seed,
            itemStats,
            played: click === null ? played : [...played, beforeTick(on, click)],
            from: on + 3,
            lost: true,
          });
        }),
      ),
    );
  });
}

/** Those whose hand lived, and how many of them got back, and with one fix or none. */
function tally(fights: readonly Fight[]) {
  const lived = fights.filter(({ died }) => !died);
  const back = lived.filter((fight) => fight.back !== null);
  return {
    fights: fights.length,
    lived: lived.length,
    back: back.length,
    first: back.filter(({ fixes }) => fixes <= 1).length,
    ticks: Math.round((back.reduce((sum, fight) => sum + fight.back!, 0) / back.length) * 10) / 10,
  };
}

describe.skipIf(!WITH_ITEM_STATS)('the two rules, on the engine', () => {
  it(
    'get a lap back in step with him from one, two or three of his actions late, and after any slip',
    async () => {
      const itemStats = await loadItemStats();
      const counts = {
        ...Object.fromEntries([1, 2, 3].map((late) => [`${late} late`, tally(lateLaps(late, itemStats))])),
        slips: tally(everySlip(itemStats)),
      };
      if (process.env.PROOF_COUNTS) process.stdout.write(`${JSON.stringify(counts)}\n`);
      for (const [from, { lived, back, first }] of Object.entries(counts)) {
        expect(lived, from).toBeGreaterThan(50);
        expect(back / lived, from).toBeGreaterThan(0.97);
        expect(first / lived, from).toBeGreaterThan(0.7);
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'are both needed: one swing next lap after a claw special as well leaves many laps out of step',
    async () => {
      const itemStats = await loadItemStats();
      const [both, one] = [{}, { special: 'hit' } as const].map((own) => tally(lateLaps(3, itemStats, own)));
      if (process.env.PROOF_COUNTS) process.stdout.write(`${JSON.stringify({ both, one })}\n`);
      expect(both.back).toBe(both.fights);
      expect(one.back / one.fights).toBeLessThan(0.7);
    },
    PROOF_TIMEOUT_MS,
  );
});
