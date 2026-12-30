import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import { isEncounterVisualEvent } from '../../../../core/events/encounterVisual';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID, OLM_SPOTANIMS } from '../../../../npcs/olm/constants';
import { PrayerType } from '../../../../types/simulation';
import type { FightRole } from '../../../partnerFight';
import { restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import type { OlmPhase } from '../../constants';
import { olmHeadRunner } from '../headRunner';
import { olmMeleeHand } from '../meleeHand';
import type { OlmPartnerView } from '../view';
import { expectActionsForetold, fight, idle, runner, staged } from './olmTeamFight';

/** What a partner reads off a live fight, and that its choices follow: his autos, his attacks switched off, a phase jump. */

vi.setConfig({ testTimeout: 60_000 });
restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const meleeHand: FightRole = { roleId: olmMeleeHand.id };
const ROLES = [
  [olmHeadRunner.label, runner()],
  [olmMeleeHand.label, meleeHand],
] as const;

describe('his autos', () => {
  it.each(ROLES)('are prayed against in the style of the last one seen, by the %s', (_label, role) => {
    const answers = { magic: 0, range: 0 };
    // A fight in which he uses both styles for long.
    const { engine, minds, advance } = staged([role], { olmStartPhase: '2' }, 2);
    const [{ views }] = minds;
    let last: 'magic' | 'range' | null = null;
    while (engine.currentTick < 160) {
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
  it.each(ROLES)('the %s still knows the Head Phase', (_label, role) => {
    const { user, partners } = fight({
      ...{ team: [role], user: idle(), mechanics: { olmStartPhase: 'head', olmAttacks: false } },
    });
    expect(user.outcome).toBe('victory');
    expect(partners[0].attacks.made).toBeGreaterThan(20);
  });

  it('both hands of P3 still come down together', () => {
    for (const seed of [1, 2]) {
      const { engine, advance } = staged([runner(), meleeHand], { olmStartPhase: '3', olmAttacks: false }, seed);
      const standing = () =>
        [OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID].map((id) =>
          engine.getState().npcs.some((npc) => npc.id === id && npc.alive),
        );
      let regained = 0;
      let before = standing();
      while (before.includes(true) && engine.currentTick < 1500) {
        advance();
        const now = standing();
        regained += now.filter((up, index) => up && !before[index]).length;
        before = now;
      }
      expect(before, `seed ${seed}`).toEqual([false, false]);
      expect(regained, `seed ${seed}`).toBeLessThanOrEqual(1);
    }
  });

  it('and on again in mid-fight, his next action is still known, and who leads him', () => {
    const { minds, advance, set } = staged([meleeHand, runner()], { olmStartPhase: '2' });
    const [{ views }] = minds;
    const last = () => views[views.length - 1];
    advance(30);
    expect(last()).toMatchObject({ phase: 2, head: { side: 'east' }, led: true });
    set({ olmAttacks: false });
    advance(1);
    expect(last()).toMatchObject({ phase: 2, head: null });
    const swings = minds.map(({ views: seen }) => seen[seen.length - 1].self.nextAttackTick);
    advance(60);
    expect(last()).toMatchObject({ phase: 2, head: null, led: true });
    for (const [index, { views: seen }] of minds.entries()) {
      expect(seen[seen.length - 1].self.nextAttackTick).toBeGreaterThan(swings[index] + 40);
    }
    set({ olmAttacks: true });
    const from = views.length;
    advance(40);
    expect(expectActionsForetold(views, from)).toBeGreaterThan(8);
  });
});

describe('a practice phase jump', () => {
  type Stage = ReturnType<typeof staged>;
  const JUMPS = [
    ['a phase chip', ({ engine }: Stage, phase: OlmPhase) => engine.applyBossHpPreset(400, String(phase))],
    [
      'a command',
      ({ engine }: Stage, phase: OlmPhase) =>
        engine.queueEncounterCommand({ encounter: 'great_olm', type: 'jump-phase', phase }),
    ],
  ] as const;

  /**
   * Plays until `holds` of the first partner's view, then jumps and shows the view it had and the next. The search for a
   * fight it comes to that in starts at seed `from`, one that does: played from 1, most of the time went into others.
   */
  function jumpWhen(
    holds: (view: OlmPartnerView, was: OlmPartnerView) => boolean,
    jump: (stage: Stage, phase: OlmPhase) => boolean,
    from: number,
    phase: OlmPhase = 2,
  ) {
    for (let seed = from; seed < from + 12; seed++) {
      const stage = staged([runner(), meleeHand], { olmStartPhase: '2' }, seed);
      const [{ views }] = stage.minds;
      while (stage.engine.currentTick < 200) {
        stage.advance();
        const before = views[views.length - 1];
        if (before.phase !== 2 || !holds(before, views[views.length - 2])) continue;
        expect(jump(stage, phase)).toBe(true);
        stage.advance();
        return { stage, views, before, after: views[views.length - 1] };
      }
    }
    throw new Error('it never came to that');
  }
  const hurt = ({ health }: OlmPartnerView) => health.mage < 0.9 && health.melee < 0.9;

  it.each(JUMPS)('to the same phase by %s starts the fight over', (_how, jump) => {
    const { stage, views, before, after } = jumpWhen(
      (view) => hurt(view) && view.spheres.some(({ lands }) => lands > view.tick + 2) && view.autoStyle !== null,
      jump,
      1,
    );
    expect(before.othersOn).toHaveLength(1);
    expect(after).toMatchObject({ phase: 2, health: { mage: 1, melee: 1 }, spheres: [], autoStyle: null });
    expect(after).toMatchObject({ othersOn: [], lastSetters: [], dropsOn: [], acid: [], led: true });
    const from = views.length - 1;
    stage.advance(40);
    expect(expectActionsForetold(views, from)).toBeGreaterThan(8);
    // Only once: what it sees from then on, it keeps.
    expect(views.slice(from).some(({ autoStyle }) => autoStyle !== null)).toBe(true);
    expect(views[views.length - 1].health.mage).toBeLessThan(1);
  });

  it.each(JUMPS)('by %s forgets a burn, a spit and a crystal still in the air', (_how, jump) => {
    const air: readonly (readonly [seed: number, holds: Parameters<typeof jumpWhen>[0]])[] = [
      // On its way to someone who does not burn yet: whoever does is first seen seven ticks or more before it burns again.
      [
        1,
        ({ burns, tick }, was) =>
          burns.some(({ id, next }) => next > tick + 1 && next < tick + 7 && !was.burns.some((burn) => burn.id === id)),
      ],
      [7, ({ acid, tick }) => acid.some(({ from }) => from > tick + 1)],
      [3, ({ dropsOn }) => dropsOn.length > 1],
    ];
    for (const [seed, holds] of air) {
      const { after } = jumpWhen(holds, jump, seed);
      expect(after).toMatchObject({ burns: [], acid: [], dropsOn: [] });
    }
  });

  it('leaves the prayers lightning put out as they are', () => {
    const { before, after } = jumpWhen(({ prayersFrom, tick }) => prayersFrom > tick + 3, JUMPS[0][1], 7);
    expect(after.prayersFrom).toBe(before.prayersFrom);
    expect(after.health).toEqual({ mage: 1, melee: 1 });
  });

  it('to the Head Phase or P1 is counted from too', () => {
    for (const phase of ['head', 1] as const) {
      const { stage, views, after } = jumpWhen(hurt, JUMPS[0][1], 1, phase);
      expect(after.phase).toBe(phase);
      const from = views.length - 1;
      stage.advance(40);
      expect(expectActionsForetold(views, from)).toBeGreaterThan(8);
    }
  });
});
