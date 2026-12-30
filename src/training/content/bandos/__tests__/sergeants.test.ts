// @vitest-environment node

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { isNpcTargetable } from '../../../../core/actors/NpcActor';
import { isCoreEvent } from '../../../../core/events/types';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { PrayerType } from '../../../../types/simulation';
import { itemStatsAvailable, loadItemStats, plainEngineFor, saveArena } from '../../../__tests__/testEngine';
import { type AttemptTick, exampleTake, runAttempt, scriptedPerformer, TrainingDriver } from '../../../driver';
import { TechJudge } from '../../../judge';
import type { BeatContext, Sample, Take, TakeInput } from '../../../model';
import { beforeOffset, protect } from '../../../tech';
import {
  attackSergeant,
  bandosState,
  CLEANUP_ORDER,
  cleanupApplies,
  GRAARDOR,
  protectAgainst,
  SERGEANTS,
  type Sergeant,
} from '../binding';
import { lapsThrough } from '../doorAltar';
import { GRAARDOR_DIES_ON } from '../seeds';
import sergeantControls from '../sergeants.controls';
import sergeants from '../sergeants.tech';

/**
 * The clean-up lesson on the engine with the game's item stats: the lap played up to Graardor's death
 * opens it on the pinned tick with all three sergeants alive, each part ends on a real death, and a
 * sergeant's attacks are judged by the prayer on the tick he starts them.
 */

const WITH_ITEM_STATS = itemStatsAvailable();
let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (WITH_ITEM_STATS) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena = () => {};
beforeEach(() => {
  restoreArena = saveArena();
});
afterEach(() => restoreArena());

interface Seen {
  readonly tick: number;
  readonly prayer: PrayerType | null;
  readonly attacks: readonly string[];
  readonly deaths: readonly string[];
  readonly playerDamage: number;
}

/**
 * The example, with Steelwill attacked `delay` ticks later and `extra` inputs by absolute tick, with
 * what each tick showed.
 */
function play(extra: ReadonlyMap<number, readonly TakeInput[]> = new Map(), delay = 0) {
  const engine = plainEngineFor(sergeants, itemStats);
  const seen: Seen[] = [];
  const own = exampleTake(sergeants);
  const take = {
    ...own,
    steelwill: own.steelwill.map((input) =>
      input.input.kind === 'action' && input.input.action.type === 'attackTarget'
        ? { ...input, beforeOffset: input.beforeOffset + delay }
        : input,
    ),
  };
  const example = scriptedPerformer(take, sergeants);
  const attempt = runAttempt(
    engine,
    sergeants,
    (context) => [...example(context), ...(extra.get(context.nextTick) ?? [])],
    ({ sample }: AttemptTick) =>
      seen.push({
        tick: sample.tick,
        prayer: sample.state.activePrayer,
        attacks: sample.events.flatMap((event) =>
          event.type === 'attack_started' && event.targetId === 'player' ? [String(event.sourceId)] : [],
        ),
        deaths: sample.events.flatMap((event) => (event.type === 'actor_died' ? [String(event.actorId)] : [])),
        playerDamage: sample.events.reduce(
          (sum, event) => sum + (isCoreEvent(event, 'hit_applied') && event.targetId === 'player' ? event.damage : 0),
          0,
        ),
      }),
  );
  return { attempt, seen };
}

const deathOf = (seen: readonly Seen[], sergeant: keyof typeof SERGEANTS) =>
  seen.find((tick) => tick.deaths.includes(SERGEANTS[sergeant].id))?.tick;

describe.skipIf(!WITH_ITEM_STATS)('the clean-up on the engine, with the game item stats', () => {
  it("opens on Graardor's death, made by the lap's own inputs, with all three sergeants alive and nothing pending", () => {
    expect(sergeants.situation.prefix).toEqual(lapsThrough(GRAARDOR_DIES_ON - 1));
    expect(sergeants.situation.throughTick).toBe(GRAARDOR_DIES_ON - 1);
    const driver = new TrainingDriver(plainEngineFor(sergeants, itemStats));
    const { sample: before } = driver.applySituation(sergeants);
    expect(before.state.npcs.find((npc) => npc.id === GRAARDOR)?.alive).toBe(true);
    // The lap kept him from ever attacking.
    expect(bandosState(before)?.bossAttackCount).toBe(0);
    const death = driver.advance()!;
    expect(death.tick).toBe(GRAARDOR_DIES_ON);
    expect(death.events.some((event) => event.type === 'actor_died' && event.actorId === GRAARDOR)).toBe(true);
    expect(bandosState(death)?.lastBossAttack).toBeNull();
    for (const sergeant of CLEANUP_ORDER) {
      const npc = death.state.npcs.find((each) => each.id === SERGEANTS[sergeant].id);
      expect(npc?.alive, sergeant).toBe(true);
      expect(npc !== undefined && isNpcTargetable(npc, death.tick), sergeant).toBe(true);
    }
    expect(death.pendingLocInteraction).toBeNull();
  });

  it('passes each part of the example, each opened by the death before it, in the order taught', () => {
    const { attempt, seen } = play();
    expect(attempt.verdict.passed).toBe(true);
    expect(attempt.ending).toBe('All three sergeants are dead.');
    expect(attempt.cycles.map((cycle) => [cycle.sectionId, cycle.verdict?.passed])).toEqual([
      ['steelwill', true],
      ['grimspike', true],
      ['strongstack', true],
    ]);
    const deaths = CLEANUP_ORDER.map((sergeant) => deathOf(seen, sergeant)!);
    expect(attempt.cycles.map((cycle) => cycle.startTick)).toEqual([GRAARDOR_DIES_ON, deaths[0], deaths[1]]);
    expect(deaths).toEqual([...deaths].sort((a, b) => a - b));
  });

  it("judges no attack started on the tick a part opens: Steelwill's cast as Graardor dies came first", () => {
    const { attempt, seen } = play();
    const opening = seen.find((tick) => tick.tick === GRAARDOR_DIES_ON)!;
    expect(opening.attacks).toContain(SERGEANTS.steelwill.id);
    expect(opening.prayer).toBe(PrayerType.ProtectRange);
    expect(attempt.cycles[0].verdict?.passed).toBe(true);
  });

  it("judges a sergeant's attack on his killing tick in his own part, and a spell in the air by its cast", () => {
    // A kill that lands on a tick he casts (K12: a sergeant due to attack on his killing tick still does).
    const delay = Array.from({ length: 12 }, (_, each) => each).find((each) => {
      const { seen } = play(new Map(), each);
      const dies = deathOf(seen, 'steelwill');
      return dies !== undefined && seen.find((tick) => tick.tick === dies)!.attacks.includes(SERGEANTS.steelwill.id);
    });
    expect(delay).toBeDefined();
    const { attempt, seen } = play(new Map(), delay);
    const steelwillDies = deathOf(seen, 'steelwill')!;
    // Switching to Protect from Missiles the tick after, as the lesson asks, is no miss on that cast,
    // whatever is prayed when it lands (policy 5).
    expect(seen.find((tick) => tick.tick === steelwillDies + 1)!.prayer).toBe(PrayerType.ProtectRange);
    expect(attempt.cycles.map((cycle) => cycle.verdict?.passed)).toEqual([true, true, true]);
    // Switching before it fails Steelwill's own part, on that tick, not Grimspike's.
    const early = play(new Map([[steelwillDies, [protect('range')]]]), delay);
    expect(early.attempt.verdict).toMatchObject({
      passed: false,
      sectionId: 'steelwill',
      evidence: 'Protection prayer',
      tick: steelwillDies,
    });
  });

  it("passes while another sergeant hits the player: only the part's own sergeant is judged", () => {
    const { attempt, seen } = play();
    const steelwillDies = deathOf(seen, 'steelwill')!;
    const damaged = seen.filter(
      (tick) => tick.tick > GRAARDOR_DIES_ON && tick.tick <= steelwillDies && tick.playerDamage > 0,
    );
    expect(damaged.length).toBeGreaterThan(0);
    expect(attempt.cycles[0].verdict?.passed).toBe(true);
  });
});

/**
 * `take`'s parts played in practice, which judges every part to the end: each part's cycle as judged.
 * Inputs by part and offset from its opening death, as the lesson's own take is.
 */
function practise(take: Take) {
  const attempt = runAttempt(
    plainEngineFor(sergeants, itemStats),
    sergeants,
    scriptedPerformer(take, sergeants),
    undefined,
    { stopWhen: () => false },
  );
  return attempt.cycles.map((cycle) => ({
    sectionId: cycle.sectionId,
    verdict: cycle.verdict,
  }));
}

describe.skipIf(!WITH_ITEM_STATS)('the clean-up after a kill out of order', () => {
  // Grimspike killed first under Protect from Magic; his death opens the second part with Steelwill next.
  const grimspikeFirst = [beforeOffset(1, protectAgainst('steelwill')), beforeOffset(1, attackSergeant('grimspike'))];
  const strongstackLast = [
    beforeOffset(1, protectAgainst('strongstack')),
    beforeOffset(1, attackSergeant('strongstack')),
  ];

  it('keeps the order miss and judges the next part against the sergeant then first, settling every part', () => {
    const cycles = practise({
      steelwill: grimspikeFirst,
      grimspike: [beforeOffset(1, attackSergeant('steelwill'))],
      strongstack: strongstackLast,
    });
    expect(cycles).toEqual([
      {
        sectionId: 'steelwill',
        verdict: expect.objectContaining({
          passed: false,
          evidence: 'Kill order',
          reason: 'Grimspike died before Steelwill.',
        }),
      },
      // Killing Steelwill under Protect from Magic is right for the part he is first in.
      { sectionId: 'grimspike', verdict: expect.objectContaining({ passed: true }) },
      { sectionId: 'strongstack', verdict: expect.objectContaining({ passed: true }) },
    ]);
  });

  it('judges that part on Protect from Magic, not the prayer against the sergeant it is named for', () => {
    const cycles = practise({
      steelwill: grimspikeFirst,
      grimspike: [beforeOffset(1, protectAgainst('grimspike')), beforeOffset(1, attackSergeant('steelwill'))],
      strongstack: strongstackLast,
    });
    expect(cycles[1]).toMatchObject({
      sectionId: 'grimspike',
      verdict: {
        passed: false,
        evidence: 'Protection prayer',
        reason: 'Steelwill cast a spell while Protect from Magic was off.',
      },
    });
    expect(cycles.every((cycle) => cycle.verdict !== null)).toBe(true);
  });
});

/** A tell on which `living` sergeants are alive, attacking `target` under `prayer`. */
function tell(
  living: readonly (keyof typeof SERGEANTS)[],
  input: TakeInput,
  options: { readonly target?: string | null; readonly prayer?: PrayerType | null } = {},
): BeatContext {
  const sample = {
    tick: 100,
    events: [],
    attacking: options.target != null,
    state: {
      npcs: CLEANUP_ORDER.map((sergeant) => ({ id: SERGEANTS[sergeant].id, alive: living.includes(sergeant) })),
      attackTarget: options.target ?? null,
      activePrayer: options.prayer ?? null,
    },
  } as unknown as Sample;
  return {
    sectionId: 'grimspike',
    cycle: 1,
    offset: 1,
    sample,
    input: { beforeOffset: 1, input },
    resolved: input,
    variation: null,
  };
}

describe.skipIf(!WITH_ITEM_STATS)('the clean-up controls, played', () => {
  it('press a prayer only to switch to it, never on one already on (that would turn it off)', () => {
    for (const control of sergeantControls.controls) {
      let prayer: PrayerType | null = null;
      runAttempt(
        plainEngineFor(sergeants, itemStats),
        sergeants,
        scriptedPerformer(control.take, sergeants),
        ({ sample, inputs }: AttemptTick) => {
          for (const input of inputs) {
            if (input.kind !== 'action' || input.action.type !== 'protectionPrayer') continue;
            expect(input.action.prayer, `${control.name}, before tick ${sample.tick}`).not.toBe(prayer);
          }
          prayer = sample.state.activePrayer;
        },
      );
    }
  });
});

describe('sergeants that die on the same tick', () => {
  /** The clean-up judged on bare samples from Graardor's death: `deaths` by tick, everyone else alive. */
  function judged(deaths: Readonly<Record<number, readonly Sergeant[]>>) {
    const judge = new TechJudge(sergeants, GRAARDOR_DIES_ON - 1);
    const dead = new Set<string>();
    for (let tick = GRAARDOR_DIES_ON; !judge.done && tick < GRAARDOR_DIES_ON + 60; tick++) {
      const dying = (deaths[tick] ?? []).map((sergeant) => SERGEANTS[sergeant].id);
      const ids = tick === GRAARDOR_DIES_ON ? [GRAARDOR, ...dying] : dying;
      for (const id of ids) dead.add(id);
      judge.observe({
        tick,
        events: ids.map((actorId, index) => ({ eventId: tick * 10 + index, tick, type: 'actor_died', actorId })),
        walkHeld: false,
        walkTarget: null,
        pendingLocInteraction: null,
        usableLocInteractions: [],
        attacking: false,
        state: {
          npcs: [GRAARDOR, ...CLEANUP_ORDER.map((each) => SERGEANTS[each].id)].map((id) => ({
            id,
            alive: !dead.has(id),
            history: new Map(),
          })),
          damageHistory: [],
          eventLog: [],
          activePrayer: null,
          attackTarget: null,
        },
      } as unknown as Sample);
    }
    return judge.result();
  }

  it('keep the order when they are the next in it: the part of the one killed with him judges nothing', () => {
    const result = judged({ 70: ['steelwill', 'grimspike'], 80: ['strongstack'] });
    expect(result.verdict).toMatchObject({ passed: true, ending: 'All three sergeants are dead.' });
    expect(result.cycles.map((cycle) => [cycle.sectionId, cycle.verdict?.passed])).toEqual([
      ['steelwill', true],
      ['strongstack', true],
    ]);
  });

  it('break it when one of them comes after a sergeant still alive', () => {
    const result = judged({ 70: ['steelwill', 'strongstack'], 80: ['grimspike'] });
    expect(result.cycles[0]).toMatchObject({
      sectionId: 'steelwill',
      verdict: { passed: false, evidence: 'Kill order', reason: 'Strongstack died before Grimspike.' },
    });
  });
});

describe("the clean-up's parts in Results", () => {
  it('name each part and its timeout by its place, never a sergeant it may not judge', () => {
    const names = Object.values(SERGEANTS).map((sergeant) => sergeant.name);
    for (const section of sergeants.sections) {
      const said = [
        section.name ?? '',
        section.until?.onTimeout.passed === false ? section.until.onTimeout.reason : '',
        section.goal.timeout,
      ];
      for (const text of said) for (const name of names) expect(text, section.id).not.toContain(name);
    }
    expect(sergeants.sections.map((section) => section.name)).toEqual(['First kill', 'Second kill', 'Last kill']);
  });
});

describe("Guided's say in the clean-up", () => {
  it("asks for the part's own sergeant and prayer while he is the first alive", () => {
    expect(cleanupApplies(tell(['grimspike', 'strongstack'], attackSergeant('grimspike')))).toBeUndefined();
    expect(cleanupApplies(tell(['grimspike', 'strongstack'], protectAgainst('grimspike')))).toBeUndefined();
  });

  it('directs to the first sergeant alive in the order after one was killed out of it', () => {
    // Grimspike died first: the Grimspike part opens with Steelwill still up.
    expect(cleanupApplies(tell(['steelwill', 'strongstack'], attackSergeant('grimspike')))).toEqual({
      kind: 'instead',
      input: attackSergeant('steelwill'),
      prompt: 'Attack Steelwill.',
    });
    expect(cleanupApplies(tell(['steelwill', 'strongstack'], protectAgainst('grimspike')))).toEqual({
      kind: 'instead',
      input: protectAgainst('steelwill'),
      prompt: 'Switch to Protect from Magic.',
    });
  });

  it('still asks for the attack when an equip called it off and only the target was kept', () => {
    const kept = tell(['grimspike'], attackSergeant('grimspike'), { target: SERGEANTS.grimspike.id });
    expect(cleanupApplies({ ...kept, sample: { ...kept.sample, attacking: false } })).toBeUndefined();
  });

  it('asks nothing already done: the target already attacked, the prayer already on', () => {
    expect(
      cleanupApplies(tell(['grimspike'], attackSergeant('grimspike'), { target: SERGEANTS.grimspike.id })),
    ).toMatchObject({ kind: 'satisfied' });
    expect(
      cleanupApplies(tell(['grimspike'], protectAgainst('grimspike'), { prayer: PrayerType.ProtectRange })),
    ).toEqual({ kind: 'satisfied', reason: 'Protect from Missiles is already on.' });
  });
});
