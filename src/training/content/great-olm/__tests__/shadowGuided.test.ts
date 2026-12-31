// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { examplePlayed, withCtrl } from '../../../__tests__/answersProof';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { memoryStorage } from '../../../__tests__/memoryStorage';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { TECHS } from '../../../catalog';
import type { TakeInput } from '../../../model';
import { PerformanceCache } from '../../../performance';
import { TrainingSession } from '../../../session';
import { practiceOffers } from '../../../sessionView';
import { variationsOf, walkTo } from '../../../tech';
import { attackPart } from '../binding';
import { LONGRANGE_ON } from '../shadowCycle';
import { SHADOW_LESSONS } from './shadowLessons';

/** Guided on the 5-tick mage hand through the session: when it holds, and that following it finishes every lesson. */

const CACHE = new PerformanceCache();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (itemStatsAvailable()) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  vi.stubGlobal('localStorage', memoryStorage());
  setStorageNamespace('');
});
afterEach(() => {
  restoreArena();
  vi.unstubAllGlobals();
});

async function open(id: string, mode: 'solo' | 'guided') {
  const lesson = TECHS.find((tech) => tech.id === id)!;
  const host = new FakeHost(engineFor(variationsOf(lesson)[0], itemStats), CACHE);
  const session = new TrainingSession<FakeFrame>(lesson, host, mode);
  await host.settle();
  session.start();
  return { host, session, view: () => session.getSnapshot() };
}

/**
 * Guided on `id`, answered as it asks: a ground click on its marked tile, any other input as it is. `prompt`:
 * a learner who clicks each running prompt as it shows, or one who clicks only while the fight is held.
 * `first`: what they try before that, by offset; `took` has the offsets it was taken on.
 */
async function guided(id: string, prompt: boolean, first?: (offset: number, input: TakeInput) => TakeInput | null) {
  const { host, session, view } = await open(id, 'guided');
  /** The offsets the fight was held on, by the tick each answer lands on. */
  const holds: number[] = [];
  const said = new Set<string>();
  const took: number[] = [];
  const answer = () => {
    for (const { input, aim } of session.getHeldInputs() ?? []) {
      const offset = host.engine.currentTick + 1 - LONGRANGE_ON;
      const own = first?.(offset, input) ?? null;
      if (own !== null) {
        host.learner(own);
        if (session.getHeldInputs() === null) {
          took.push(offset);
          continue;
        }
      }
      host.learner(aim?.mark ? walkTo(aim.mark.step) : input);
    }
  };
  for (let guard = 0; guard < 400 && view().guided?.state !== 'done'; guard++) {
    if (view().phase === 'holding') holds.push(host.engine.currentTick + 1 - LONGRANGE_ON);
    if (view().phase === 'holding' || (prompt && view().guided?.flow?.now)) answer();
    expect(view().phase, `offset ${host.engine.currentTick - LONGRANGE_ON}: not answered`).not.toBe('holding');
    host.tick();
    expect(view().lap?.state).not.toBe('off-track');
    const { note } = view();
    if (note !== null) said.add(note.text);
  }
  return { holds, took, said: [...said], playedThrough: view().guided?.playedThrough };
}

const HOLDS: Readonly<Record<string, readonly number[]>> = {
  // LR's switch and cast and the switch back; then each part's run and cast.
  'olm-shadow-west-start': [-3, 0, 2, 13, 15],
  'olm-shadow-west-lap': [-3, 0, 2, 13, 15, 21, 25, 37, 40, 49, 50, 56, 58, 60],
  'olm-shadow-west-pull': [25],
  // The last return is not asked for: they may cast from Past middle, and then the run on 56 is the one that counts.
  'olm-shadow-west-three-one': [37, 40, 49, 50, 56],
  'olm-shadow-east-start': [-3, 0, 2, 11, 15],
  'olm-shadow-east-lap': [-3, 0, 2, 11, 15, 29, 30, 37, 38, 40],
  'olm-shadow-east-one': [29, 30],
};

describe.skipIf(!itemStatsAvailable())('Guided on the 5-tick mage hand', () => {
  it.each(
    SHADOW_LESSONS.map(({ id }) => id),
  )('%s: holds at each part, and only there for a learner who keeps up; both finish it', async (id) => {
    const quick = await guided(id, true);
    expect(quick).toMatchObject({ playedThrough: true, said: [] });
    expect(quick.holds).toEqual(HOLDS[id]);
    // One who clicks only when the fight stops is held for every other click, and finishes it too.
    const slow = await guided(id, false);
    expect(slow).toMatchObject({ playedThrough: true, said: [] });
    expect(slow.holds.length).toBeGreaterThan(quick.holds.length);
    expect(slow.holds).toEqual(expect.arrayContaining([...quick.holds]));
    if (process.env.SHADOW_HOLDS) process.stdout.write(`${id}: ${quick.holds.length}, ${slow.holds.length}\n`);
  });

  it.each([
    'olm-shadow-west-lap',
    'olm-shadow-west-three-one',
  ])('%s: takes an attack for the last return from farther on, asks for no cast after it, and finishes', async (id) => {
    const attack = attackPart('mage');
    for (const click of [attack, withCtrl(attack)]) {
      const { took, playedThrough } = await guided(id, true, (offset, input) => {
        if (input.kind !== 'walk') return null;
        return offset === 51 ? walkTo([33, 42]) : click;
      });
      expect(took).toEqual([51, 53]);
      expect(playedThrough).toBe(true);
    }
  });

  it.each([
    'olm-shadow-west-lap',
    'olm-shadow-east-lap',
  ])('%s: a learner who tries every cast with Ctrl held is refused where the drag is needed, and finishes', async (id) => {
    const { took, playedThrough } = await guided(id, true, (_offset, input) =>
      input.kind === 'action' && input.action.type === 'attackTarget' ? withCtrl(input) : null,
    );
    expect(took.length).toBeGreaterThan(5);
    expect(took).not.toContain(id.includes('west') ? 15 : 30);
    expect(playedThrough).toBe(true);
  });
});

describe.skipIf(!itemStatsAvailable())('a miss on the 5-tick mage hand', () => {
  /** A Drill of `id` as the example plays it, without the inputs on `without`: its receipt and the lessons it offers. */
  async function miss(id: string, ...without: number[]) {
    const { host, view } = await open(id, 'solo');
    for (const { beforeTick: tick, input } of examplePlayed(SHADOW_LESSONS.find((world) => world.id === id)!)) {
      if (without.includes(tick - LONGRANGE_ON)) continue;
      const clicks: TakeInput[] = [...(host.learnerScript.get(tick) ?? []), input];
      host.learnerScript.set(tick, clicks);
    }
    host.tickUntil(() => view().phase === 'verdict', 100);
    const receipt = view().latestJudged!;
    return [
      receipt.evidence,
      receipt.reason?.split(':')[0],
      ...practiceOffers(receipt, TECHS).map(({ techId }) => techId),
    ];
  }

  it.each([
    ['west', -3, 'LR', 'west-start'],
    ['west', 13, '2', 'west-start'],
    ['west', 26, 'PULL', 'west-pull'],
    ['west', 37, '3', 'west-three-one'],
    ['west', 49, '1', 'west-three-one'],
    ['east', -3, 'LR', 'east-start'],
    ['east', 16, 'TANK', 'east-start'],
    ['east', 29, '1', 'east-one'],
  ] as const)('%s, nothing clicked on %i: names %s, and offers its practice alone', async (wall, offset, part, practice) => {
    const [evidence, lead, ...offers] = await miss(`olm-shadow-${wall}-lap`, offset);
    expect(evidence).toBe(`${part}: Olm's attacks`);
    expect(lead).toBe(part);
    expect(offers).toEqual([`olm-shadow-${practice}`]);
  });

  it('offers nothing inside the lesson that has the part', async () => {
    expect((await miss('olm-shadow-west-start', 13)).slice(2)).toEqual([]);
    expect((await miss('olm-shadow-west-pull', 26)).slice(2)).toEqual([]);
  });
});
