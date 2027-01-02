import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import { isEncounterVisualEvent } from '../../../../core/events/encounterVisual';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_SPOTANIMS,
} from '../../../../npcs/olm/constants';
import { PrayerType } from '../../../../types/simulation';
import type { FightRole } from '../../../partnerFight';
import { restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import type { OlmPhase } from '../../constants';
import { olmMeleeHand } from '../meleeHand';
import type { OlmPartnerView } from '../view';
import { expectActionsForetold, HANDS, runner, type Stage, staged } from './olmTeamFight';

/** What a partner reads off a live fight: his autos, his attacks switched off, a phase jump. */

vi.setConfig({ testTimeout: 60_000 });
restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const meleeHand: FightRole = { roleId: olmMeleeHand.id };
const BOTH = [runner(), meleeHand] as const;

/** How often a hand that was down came back, counted a tick at a time. */
function comebacks({ npc }: Stage) {
  const standing = () => HANDS.map((id) => npc(id)?.alive === true);
  let before = standing();
  let times = 0;
  return {
    /** Counts this tick's, and says whether both are down now. */
    bothDown: (): boolean => {
      const now = standing();
      times += now.filter((up, index) => up && !before[index]).length;
      before = now;
      return !now.includes(true);
    },
    times: () => times,
  };
}

describe('his autos', () => {
  it('are prayed against in the style of the last one seen', () => {
    const answers = { magic: 0, range: 0 };
    const { engine, encounter, minds, advance } = staged([runner()], { olmStartPhase: '2' });
    const [{ views }] = minds;
    let last: 'magic' | 'range' | null = null;
    while (engine.currentTick < 110) {
      // Four times in five he keeps to a style: half of the fight for each.
      if (engine.currentTick === 60) encounter['lastAutoStyle'] = last === 'magic' ? 'range' : 'magic';
      advance();
      const seen = engine
        .getLastTickEvents()
        .filter(isEncounterVisualEvent)
        .flatMap(({ projectiles }) => projectiles.map(({ spotAnimId }) => spotAnimId));
      if (seen.includes(OLM_SPOTANIMS.magicAuto)) last = 'magic';
      if (seen.includes(OLM_SPOTANIMS.rangeAuto)) last = 'range';
      const view = views[views.length - 1];
      expect(view.autoStyle, `on ${view.tick}`).toBe(last);
      // What it clicked on what it saw a tick ago is up now, unless a sphere, whose launch puts prayers out, or lightning came between.
      const before = views[views.length - 2];
      if (before.autoStyle === null || view.prayersFrom > view.tick) continue;
      if (before.spheres.length > 0 || view.spheres.length > 0) continue;
      if (before.head === null || view.head === null) continue;
      expect(view.self.protection, `on ${view.tick}`).toBe(
        before.autoStyle === 'range' ? PrayerType.ProtectRange : PrayerType.ProtectMagic,
      );
      answers[before.autoStyle] += 1;
    }
    expect(answers.magic).toBeGreaterThan(20);
    expect(answers.range).toBeGreaterThan(20);
  });
});

describe('with his attacks switched off', () => {
  it('both roles still know the Head Phase', () => {
    const { swings, advance } = staged(BOTH, { olmStartPhase: 'head', olmAttacks: false });
    advance(60);
    for (const id of ['partner:1', 'partner:2']) {
      expect(swings.filter(({ by, at }) => by === id && at === OLM_HEAD_ACTOR_ID).length).toBeGreaterThan(6);
    }
  });

  it('both hands of P3 still come down together', () => {
    const stage = staged(BOTH, { olmStartPhase: '3', olmAttacks: false });
    stage.until('the hands', () => HANDS.every((id) => stage.npc(id)?.alive === true), 40);
    // So far ahead with one that it would come back if it were finished.
    stage.cut(OLM_RIGHT_CLAW_ACTOR_ID, 0.6);
    stage.cut(OLM_LEFT_CLAW_ACTOR_ID, 0.2);
    const hands = comebacks(stage);
    stage.until('both hands down', hands.bothDown, 130);
    expect(hands.times()).toBe(0);
  });

  it('and on again in mid-fight, his next action is still known, and who leads him', () => {
    const { minds, advance, set } = staged([meleeHand, runner()], { olmStartPhase: '2' });
    const [{ views }] = minds;
    const last = () => views[views.length - 1];
    advance(24);
    expect(last()).toMatchObject({ phase: 2, head: { side: 'east' }, led: true });
    set({ olmAttacks: false });
    advance(1);
    expect(last()).toMatchObject({ phase: 2, head: null });
    const swings = minds.map(({ views: seen }) => seen[seen.length - 1].self.nextAttackTick);
    // Longer than he is taken to be led for with nobody crossing.
    advance(52);
    expect(last()).toMatchObject({ phase: 2, head: null, led: true });
    for (const [index, { views: seen }] of minds.entries()) {
      expect(seen[seen.length - 1].self.nextAttackTick).toBeGreaterThan(swings[index] + 35);
    }
    set({ olmAttacks: true });
    const from = views.length;
    advance(24);
    expect(expectActionsForetold(views, from)).toBeGreaterThan(4);
  });
});

describe('a practice phase jump', () => {
  const JUMPS = [
    ['a phase chip', ({ engine }: Stage, phase: OlmPhase) => engine.applyBossHpPreset(400, String(phase))],
    [
      'a command',
      ({ engine }: Stage, phase: OlmPhase) =>
        engine.queueEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase }),
    ],
  ] as const;

  /** A fight two partners only watch. */
  function asleep(): Stage {
    const stage = staged(BOTH, { olmStartPhase: '2' });
    stage.sleep(true);
    return stage;
  }
  /** Plays until `holds` of the first partner's view, then a jump: the view it had and the next. */
  function jumpWhen(
    holds: (view: OlmPartnerView, was: OlmPartnerView) => boolean,
    jump: (stage: Stage, phase: OlmPhase) => boolean,
    { stage = asleep(), phase = 2 }: { stage?: Stage; phase?: OlmPhase } = {},
  ) {
    const [{ views }] = stage.minds;
    stage.until(
      'it',
      () => views[views.length - 1].phase === 2 && holds(views[views.length - 1], views[views.length - 2]),
      60,
    );
    const before = views[views.length - 1];
    expect(jump(stage, phase)).toBe(true);
    stage.advance();
    return { stage, views, before, after: views[views.length - 1] };
  }
  type Encounter = Stage['encounter'];
  type Cast = Parameters<Encounter['fireElementalAttack']>;
  /** Instead of his next auto, he does this to the first partner. */
  function nextIs(stage: Stage, cast: (encounter: Encounter, ...at: [Cast[1], Cast[2], Cast[3]]) => void): Stage {
    const { encounter } = stage;
    const autos = encounter as unknown as { fireStandardAutoAttack: Encounter['fireStandardAutoAttack'] };
    vi.spyOn(autos, 'fireStandardAutoAttack').mockImplementationOnce((_head, _inView, ctx, visuals) => {
      const actor = ctx.world.getPlayerById('partner:1')!;
      cast(encounter, { id: actor.id, actor, position: actor.position }, ctx, visuals);
    });
    return stage;
  }
  const casting = (attack: Cast[0]): Stage =>
    nextIs(asleep(), (encounter, target, ctx, visuals) =>
      encounter['fireElementalAttack'](attack, target, ctx, visuals),
    );
  const hurt = ({ health }: OlmPartnerView) => health.mage < 0.9 && health.melee < 0.9;
  /** A fight in which both hands have been hit, as the bars over them showed. */
  function fought(): Stage {
    const stage = staged(BOTH, { olmStartPhase: '2' });
    const [{ views }] = stage.minds;
    stage.until(
      'both hands hurt',
      () => hurt(views[views.length - 1]) && views[views.length - 1].autoStyle !== null,
      60,
    );
    return stage;
  }

  it.each(JUMPS)('to the same phase by %s starts the fight over', (_how, jump) => {
    const stage = nextIs(fought(), (encounter, target, ctx, visuals) =>
      encounter['firePrayerSphere'](target, 'magic', 8, ctx, visuals),
    );
    // On a tick that no attack is about to leave on, as the jump would not stop it.
    const quiet = (tick: number) =>
      stage.minds.every(({ views: seen }) => seen[seen.length - 1].self.nextAttackTick > tick + 1);
    const { views, before, after } = jumpWhen(
      ({ spheres, tick }) => spheres.some(({ lands }) => lands > tick + 1) && quiet(tick),
      jump,
      { stage },
    );
    expect(before.othersOn).toHaveLength(1);
    expect(before.health.mage).toBeLessThan(1);
    const fresh = () => stage.minds[1].views.slice(-2).map(({ meleeHandFresh }) => meleeHandFresh);
    expect(fresh()).toEqual([false, true]);
    expect(after).toMatchObject({ phase: 2, health: { mage: 1, melee: 1 }, spheres: [], autoStyle: null });
    expect(after).toMatchObject({ othersOn: [], lastSetters: [], dropsOn: [], acid: [], led: true });
    const from = views.length - 1;
    stage.advance(26);
    expect(expectActionsForetold(views, from)).toBeGreaterThan(4);
    // Only once: what it sees from then on, it keeps.
    expect(views.slice(from).some(({ autoStyle }) => autoStyle !== null)).toBe(true);
    expect(views[views.length - 1].health.mage).toBeLessThan(1);
  });

  const AIR: readonly (readonly [string, Cast[0], Parameters<typeof jumpWhen>[0]])[] = [
    [
      'a burn',
      'deepBurn',
      // On its way to someone who does not burn yet: whoever does is first seen seven ticks or more before it burns again.
      ({ burns, tick }, was) =>
        burns.some(({ id, next }) => next > tick + 1 && next < tick + 7 && !was.burns.some((burn) => burn.id === id)),
    ],
    ['a spit', 'acidSpray', ({ acid, tick }) => acid.some(({ from }) => from > tick + 1)],
    ['a crystal', 'targetedCrystals', ({ dropsOn }) => dropsOn.length > 1],
  ];
  it.each(
    AIR.flatMap(([what, attack, holds]) => JUMPS.map(([how, jump]) => [how, what, attack, holds, jump] as const)),
  )('by %s forgets %s still in the air', (_how, _what, attack, holds, jump) => {
    const { after } = jumpWhen(holds, jump, { stage: casting(attack) });
    expect(after).toMatchObject({ burns: [], acid: [], dropsOn: [] });
  });

  it('leaves the prayers lightning put out as they are', () => {
    const stage = asleep();
    stage.advance(8);
    // It stands still, and a bolt comes up its column.
    const [x, y] = stage.engine['worldState'].getPlayerById('partner:1')!.position;
    stage.encounter['lightningBolts'].push({ id: 'bolt-x', x, y: y - 3, dy: 1, spawnTick: stage.engine.currentTick });
    const { before, after } = jumpWhen(({ prayersFrom, tick }) => prayersFrom > tick + 3, JUMPS[0][1], { stage });
    expect(after.prayersFrom).toBe(before.prayersFrom);
    expect(after.health).toEqual({ mage: 1, melee: 1 });
  });

  it('to the Head Phase or P1 is counted from too', () => {
    for (const phase of ['head', 1] as const) {
      const { stage, views, after } = jumpWhen(({ head }) => head !== null, JUMPS[0][1], { phase });
      expect(after.phase).toBe(phase);
      const from = views.length - 1;
      stage.advance(40);
      expect(expectActionsForetold(views, from)).toBeGreaterThan(8);
    }
  });
});
