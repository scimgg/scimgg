// @vitest-environment node

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStorageNamespace } from '../../../../util/storage';
import { examplePlayed, play, scripted, setUpProofEngine, WITH_ITEM_STATS } from '../../../__tests__/answersProof';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { asPlayed } from '../../../__tests__/lessonFixtures';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { inWorld } from '../../../__tests__/sessionFixtures';
import { engineFor, itemStatsAvailable, loadItemStats } from '../../../__tests__/testEngine';
import type { LapCheck, Sample, Tech, TickInput } from '../../../model';
import { TrainingSession } from '../../../session';
import { beforeTick, variationsOf, walkTo } from '../../../tech';
import { olm } from '../binding';
import { LAP_CHECKS } from '../lapCheck';
import meleeCycle from '../melee-cycle.tech';
import meleeRecover from '../melee-recover.tech';
import meleeSetup from '../melee-setup.tech';
import { BACK_WORLDS, type BackCase, endsOn, opensOn } from '../meleeBack';
import { ATTACK, FIRST_LAP_TICK, quietUntil } from '../meleeCycle';
import { standardTile } from '../standardTiles';

/**
 * Whether a 4:1 lap is a good one, and what to do about one that is not: read from Olm's own actions on the real
 * engine, and as a session shows it in Watch, Guided, Drill and Review.
 */
setUpProofEngine();
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => vi.unstubAllGlobals());

/** Which of its checks a view shows. */
const named = (check: LapCheck | null | undefined) =>
  check == null ? null : (Object.entries(LAP_CHECKS).find(([, each]) => each === check)?.[0] ?? 'unknown');

/** Every change of `world`'s check in a fight from the one before it, by tick after `from`. */
function changes(world: Tech, samples: readonly Sample[], from: number): string[] {
  const follow = world.check!.follow();
  let last: string | null = 'before';
  return samples.flatMap((sample) => {
    const now = named(follow(sample));
    if (now === last) return [];
    last = now;
    return [`${sample.tick - from} ${now}`];
  });
}
const run = (world: Tech, inputs: readonly TickInput[], through: number) =>
  play({ name: world.id, world, example: [] }, through, scripted(inputs)).samples;

const EXAMPLES: Readonly<Record<BackCase, readonly string[]>> = {
  // The short lap shows one action of his, which says nothing yet.
  twice: ['0 once', '4 twice', '16 once', '32 good'],
  special: ['0 once', '4 special', '8 once', '12 good', '24 once', '28 good'],
};

it('says each in words, with what to do about it', () => {
  expect(LAP_CHECKS).toEqual({
    before: { state: 'open', happened: 'No hit yet', answer: null },
    once: { state: 'open', happened: 'Olm hit you once', answer: null },
    good: { state: 'good', happened: 'Olm hit you once', answer: "You're in the cycle. Keep going." },
    twice: { state: 'fix', happened: 'Olm hit you twice', answer: 'Skip a hit next cycle.' },
    special: { state: 'fix', happened: 'Olm used his special', answer: 'His next attack starts a new cycle.' },
    portal: { state: 'fix', happened: 'Olm used his special', answer: 'Stand on the portal.' },
  });
});

describe.skipIf(!WITH_ITEM_STATS)('the lap check, on the engine', () => {
  it.each(BACK_WORLDS.map((each, index) => ({ ...each, index })))('$name: lap by lap', ({ case: each, index }) => {
    const world = variationsOf(meleeRecover)[index];
    const samples = run(world, examplePlayed(world), opensOn(each) + endsOn(each));
    expect(changes(world, samples, opensOn(each))).toEqual(EXAMPLES[each]);
  });

  it('is good on a clean lap in the lessons before it, whatever he does out of sight of the learner', () => {
    for (const lesson of [meleeCycle, meleeSetup]) {
      for (const world of variationsOf(lesson)) {
        const seen = changes(world, run(world, examplePlayed(world), FIRST_LAP_TICK + 16), FIRST_LAP_TICK);
        expect(seen.at(-1), world.id).toBe('8 good');
        expect(seen.join(), world.id).not.toMatch(/twice|special|portal/);
      }
    }
  });

  it("follows the learner's own lap, not the example's", () => {
    const [world] = variationsOf(meleeRecover);
    const from = opensOn('twice');
    const past = walkTo(standardTile('east', 'Mage Mid / Turn'));
    const example = examplePlayed(world);
    // They swing twice again in place of the one swing, and he attacks twice again.
    const again = [...example.filter((input) => input.beforeTick <= from + 17), beforeTick(from + 22, past)];
    expect(changes(world, run(world, again, from + 23), from).slice(-2)).toEqual(['16 once', '20 twice']);
    // Past the middle before he acts again, there is one hit and nothing more to say.
    const leaves = [...example.filter((input) => input.beforeTick <= from + 1), beforeTick(from + 2, past)];
    expect(changes(world, run(world, leaves, from + 6), from)).toEqual(['0 once']);
  });

  it('counts an attack after his rest as the second, and starts again after his special', () => {
    // A learner at the hand the whole time, through his four actions and round again: crystals, then lightning.
    const situation = olm.methodSituation({
      wall: 'east',
      style: 'melee',
      seed: 19,
      prefix: [
        ...quietUntil('east', FIRST_LAP_TICK),
        beforeTick(FIRST_LAP_TICK + 1, walkTo(standardTile('east', 'Thumb'))),
      ],
      throughTick: FIRST_LAP_TICK + 1,
    });
    const world = { ...meleeRecover, situation } as Tech;
    expect(changes(world, run(world, [], FIRST_LAP_TICK + 32), FIRST_LAP_TICK)).toEqual([
      '4 once',
      '8 good',
      '12 twice',
      '16 special',
      '20 once',
      '24 good',
      '28 twice',
      '32 portal',
    ]);
  });
});

describe.skipIf(!itemStatsAvailable())('the same as a session shows it', () => {
  const TWICE = BACK_WORLDS.findIndex(({ case: each }) => each === 'twice');
  const FROM = opensOn('twice');
  async function open(mode: 'solo' | 'guided' | 'watch') {
    const host = new FakeHost(engineFor(meleeRecover, await loadItemStats()));
    const session = new TrainingSession<FakeFrame>(meleeRecover, host, mode, inWorld(meleeRecover, TWICE));
    const view = () => session.getSnapshot();
    const check = () => named(view().check);
    const waiting = check();
    await host.settle();
    return { host, session, view, check, waiting };
  }
  /** What a run showed after each tick of the fight, as {@link changes} lists it. */
  function watchChanges(host: FakeHost, check: () => string | null) {
    const seen: string[] = [];
    let last = check();
    host.subscribe((event) => {
      if (event.type !== 'tick' || check() === null || check() === last) return;
      last = check();
      seen.push(`${event.sample.tick - FROM} ${last}`);
    });
    return seen;
  }

  it('Watch shows the frame on screen, sought backward too', async () => {
    const { session, view, check, waiting } = await open('watch');
    expect([waiting, check()]).toEqual(['before', 'before']);
    // The first frame is the held opening, the tick before his first attack.
    const at = (offset: number) => {
      expect(view().transport!.length).toBeGreaterThan(offset + 1);
      session.seek(offset + 1);
      return check();
    };
    expect([32, 4, 3, 20, 15, -1].map(at)).toEqual(['good', 'twice', 'once', 'once', 'twice', 'before']);
  });

  it('Guided shows the fight as it is played, the same as the example', async () => {
    const { host, session, view, check } = await open('guided');
    const seen = watchChanges(host, check);
    session.start();
    for (let hold = 0; hold < 40 && view().guided?.state !== 'done'; hold++) {
      host.tickUntil(() => view().phase === 'holding' || view().guided?.state === 'done', 200);
      const asked = view().guided?.hold;
      if (asked == null) break;
      const world = variationsOf(meleeRecover)[TWICE];
      const authored = world.sections[0].example.find((input) => input.beforeOffset === asked.offset)!;
      host.learner(asPlayed(authored.input));
      expect(view().phase, asked.prompt).not.toBe('holding');
    }
    expect(view().guided).toMatchObject({ state: 'done', playedThrough: true });
    // The last change comes as Guided ends, which says it in the ending's own words.
    expect(seen).toEqual(EXAMPLES.twice.slice(0, -1));
    expect(view().check).toBeNull();
  });

  it("a Drill shows the learner's own laps and claims nothing after its end; Review shows them again", async () => {
    const { host, session, view, check } = await open('solo');
    const seen = watchChanges(host, check);
    // They click the hand once and stay on it.
    host.learnerScript.set(FROM + 1, [ATTACK]);
    session.start();
    host.tickUntil(() => view().phase === 'verdict', 200);
    expect(seen.slice(0, 4)).toEqual(['0 once', '4 twice', '8 special', '12 once']);
    expect(check()).toBeNull();
    session.review();
    expect(view().phase).toBe('reviewing');
    const { length } = view().transport!;
    const shown = new Set<string | null>();
    for (let frame = 0; frame < length; frame++) {
      session.seek(frame);
      shown.add(check());
    }
    expect(shown.has(null)).toBe(false);
    expect(shown).toContain('special');
    session.closeReview();
    session.restart();
    await host.settle();
    expect(check()).toBe('before');
  });
});
