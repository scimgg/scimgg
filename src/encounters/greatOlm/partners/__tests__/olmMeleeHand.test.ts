import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import type { OptionChoices } from '../../../../core/partners/partner';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../../npcs/olm/constants';
import { PrayerType } from '../../../../types/simulation';
import type { FightRole } from '../../../partnerFight';
import { OLM_TEAM_LOOPS } from '../../__tests__/fixtures/olmTeamRolesCapture';
import { restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import { lateralOffset, type OlmPhase } from '../../constants';
import { ROW_OFFSET } from '../headPlan';
import { olmHeadRunner } from '../headRunner';
import { olmMeleeHand } from '../meleeHand';
import type { OlmPartnerView } from '../view';
import { expectActionsForetold, fight, HANDS, idle, misleading, runner, staged } from './olmTeamFight';

/** A whole fight of both of Olm's roles together, and what is the Melee Hand's alone. */

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const meleeHand: FightRole = { roleId: olmMeleeHand.id };
const BOTH = [runner(), meleeHand] as const;
const MAUL = 21003;

const PHASES = [1, 2, 3, 'head'] as const;
/** How long each phase is played before his health is cut: past the clench that the opening brings on. */
const STRETCH = 75;
/**
 * One fight of both roles beside a user who stands still, from the barrier to the end, which several tests read. After a
 * stretch of each phase Olm's health is cut to what they finish soon. Both have doubles that are misled.
 */
function playTour() {
  const { mislead, hidden } = misleading();
  const stage = staged(BOTH, { olmStartPhase: '1', olmSide: 'west' }, { seed: 4, mislead });
  const { engine, olm, until, advance, cut } = stage;
  const from: number[] = [];
  for (const phase of PHASES) {
    until(
      `phase ${phase}`,
      () => olm().phase === phase && olm().risingTicks === 0 && olm().head.state === 'active',
      150,
    );
    from.push(engine.currentTick);
    advance(STRETCH);
    if (phase === 'head') cut(OLM_HEAD_ACTOR_ID, 0.1);
    // Down to where P3's have to be finished together.
    else for (const id of HANDS) cut(id, 0.15);
  }
  until('the kill', () => engine.getState().encounterOutcome.phase !== 'active', 90);
  return { ...stage, from, hidden: hidden() };
}
describe('a whole fight', () => {
  let tour: ReturnType<typeof playTour>;
  /**
   * As in the recordings of teams, whose loops are steady: P1 or P2, both hands up, the Melee Hand not clenched, and a
   * runner crossing. With nobody to, it leads him itself, off its row ('with nobody to lead him').
   */
  const asRecorded = ({ phase, clenched, led, npcs }: OlmPartnerView) =>
    (phase === 1 || phase === 2) && !clenched && led && HANDS.every((hand) => npcs.some(({ id }) => id === hand));
  beforeAll(() => {
    clearResolvedArenaConfigs();
    tour = playTour();
  });

  it('is won by both roles together, attacking in every phase and hit by nothing they could have avoided', () => {
    const { engine, from, swings, scores } = tour;
    for (const { outcome, avoidable, inputs } of scores()) {
      expect(outcome).toBe('decided');
      expect(avoidable).toEqual([]);
      expect(inputs.illegal).toBe(0);
    }
    for (const [index, phase] of PHASES.entries()) {
      for (const id of ['partner:1', 'partner:2']) {
        const made = swings.filter(({ by, tick }) => by === id && tick >= from[index] && tick < from[index] + STRETCH);
        // One every four or five ticks, but for those a step or a hand that is shut costs.
        expect(made.length, `${id} in phase ${phase}`).toBeGreaterThanOrEqual(5);
      }
    }
    expect(engine.getState().partners?.every(({ alive }) => alive)).toBe(true);
    // The maul is for its special attack alone.
    expect(swings.filter(({ weapon, special }) => (weapon === MAUL) !== special)).toEqual([]);
  });

  it('has the Melee Hand hit from the rows recorded thumb players hit it from', () => {
    const recorded = new Set<number>();
    for (const { players, roles, side, ticks } of OLM_TEAM_LOOPS) {
      for (const [, tiles, , attacks = []] of ticks) {
        for (const [by, target] of attacks) {
          const tile = tiles[players.indexOf(by)];
          if (roles[by] === 'thumb' && target === 'melee' && tile !== null) recorded.add(lateralOffset(side, tile[1]));
        }
      }
    }
    expect(recorded.size).toBeGreaterThan(0);
    const its = tour.swings.filter(({ by }) => by === 'partner:2');
    expect(its[0].at).toBe(OLM_LEFT_CLAW_ACTOR_ID);
    const sawBefore = new Map(tour.minds[1].views.map((view) => [view.tick + 1, view]));
    const rows = its
      .filter(({ at, tick }) => at === OLM_LEFT_CLAW_ACTOR_ID && asRecorded(sawBefore.get(tick)!))
      .map(({ row }) => row);
    expect(rows.length).toBeGreaterThan(10);
    expect(rows.filter((row) => recorded.has(row)).length / rows.length).toBeGreaterThan(0.9);
  });

  it('has the Melee Hand stay out of the middle’s view, so that he turns for the runner', () => {
    const [, { views }] = tour.minds;
    const looks = views.slice(1).flatMap(({ head }, index) => {
      const was = views[index];
      if (head === null || was.head === null || head.step === was.head.step || !asRecorded(was)) return [];
      return [{ to: head.direction, row: lateralOffset(head.side, was.self.tile[1]) }];
    });
    expect(looks.length).toBeGreaterThan(12);
    expect(looks.filter(({ row }) => row < ROW_OFFSET.meleeFar).length / looks.length).toBeLessThan(0.1);
    expect(looks.some(({ to }) => to === 'LEFT')).toBe(true);
  });

  it('tells them when he acts next, from the rise on', () => {
    const { minds } = tour;
    for (const { views } of minds) expect(expectActionsForetold(views)).toBeGreaterThan(60);
  });

  it('tells them nothing nobody could see: made up otherwise, a double decides the same on every tick', () => {
    // It is held to its partner as each decides (`staged`).
    const { minds, hidden } = tour;
    expect(hidden).toBeGreaterThan(20);
    const names = new Set<string>();
    JSON.stringify(
      minds.map(({ views }) => views.slice(-200)),
      (name, value) => {
        names.add(name);
        return value;
      },
    );
    expect([...names].filter((name) => /seed|roll|accura|predict|random/i.test(name))).toEqual([]);
  });
});

describe('fights', () => {
  it('in the user’s place, alone', () => {
    const { user: score } = fight({
      ...{ team: [], userRole: meleeHand, mechanics: { olmStartPhase: '2', infiniteHealth: false }, maxTicks: 60 },
    });
    expect(score).toMatchObject({ outcome: 'unfinished', inputs: { illegal: 0 } });
    expect(score.attacks.made).toBeGreaterThan(8);
  });

  it('two on the one hand, both hitting it and dodging as one alone does', () => {
    const { advance, swings, scores } = staged([meleeHand, meleeHand], { olmStartPhase: '2', olmSide: 'west' });
    advance(60);
    for (const { avoidable, inputs } of scores()) {
      expect(avoidable).toEqual([]);
      expect(inputs.illegal).toBe(0);
    }
    for (const id of ['partner:1', 'partner:2']) {
      const made = swings.filter(({ by }) => by === id);
      expect(made[0].at).toBe(OLM_LEFT_CLAW_ACTOR_ID);
      expect(made.length).toBeGreaterThan(7);
    }
  });
});

describe('a hand that cannot be hurt', () => {
  const TICKS = 16;
  it.each(['clenched', 'healing'] as const)('is left alone while it is %s, and the Mage Hand hit instead', (how) => {
    const { engine, encounter, until, advance, swings } = staged(BOTH, { olmStartPhase: '2', olmSpecials: false });
    const its = (at: string, since: number) =>
      swings.filter((swing) => swing.by === 'partner:2' && swing.at === at && swing.tick > since);
    until('its first swing', () => its(OLM_LEFT_CLAW_ACTOR_ID, 0).length > 0, 40);
    const from = engine.currentTick;
    if (how === 'clenched') {
      encounter['leftClawState'] = 'clenched';
      encounter['leftClawClenchTicks'] = TICKS;
    } else {
      encounter['leftClawAutoHealStartTick'] = from + 1;
      encounter['leftClawAutoHealEndTick'] = from + TICKS;
    }
    advance(TICKS - 2);
    expect(its(OLM_LEFT_CLAW_ACTOR_ID, from)).toEqual([]);
    expect(its(OLM_RIGHT_CLAW_ACTOR_ID, from).length).toBeGreaterThan(1);
    // Then it goes back to its own, with the special attack it still has.
    until('its own again', () => its(OLM_LEFT_CLAW_ACTOR_ID, from).length > 0, 12);
    advance(6);
    expect(its(OLM_LEFT_CLAW_ACTOR_ID, from).map(({ weapon }) => weapon)).toEqual([MAUL, 22325]);
  });
});

describe('with its special attacks', () => {
  it('opens on a fresh Melee Hand, drains its Defence and then keeps to the Scythe', () => {
    const { swings, npc, olm, player, until, advance, cut } = staged(BOTH, { olmStartPhase: '2', olmSpecials: false });
    const its = () => swings.filter(({ by }) => by === 'partner:2');
    const made = (from = 0) =>
      its()
        .slice(from)
        .map(({ at, weapon, special }) => ({ at, weapon, special }));
    const opens = { at: OLM_LEFT_CLAW_ACTOR_ID, weapon: MAUL, special: true };
    const scythe = { at: OLM_LEFT_CLAW_ACTOR_ID, weapon: 22325, special: false };

    until('its first Scythe swing', () => its().at(-1)?.weapon === 22325, 50);
    expect(made()).toEqual([opens, opens, scythe]);
    expect(npc(OLM_LEFT_CLAW_ACTOR_ID)?.debuffs?.defenceDrain).toBeGreaterThan(0);
    // What comes back later is not for a hand it is already hitting.
    player('partner:2').specialAttack.energy = 100;
    until('a clench', () => olm().leftClaw.state === 'clenched', 60);
    const clenched = its().length;
    expect(made(2)).toEqual(Array(clenched - 2).fill(scythe));
    advance(12);
    expect(made(clenched).length).toBeGreaterThan(1);
    for (const swing of made(clenched)) expect(swing).toMatchObject({ at: OLM_RIGHT_CLAW_ACTOR_ID, special: false });

    // The next phase's is another hand.
    for (const id of HANDS) cut(id, 0.01);
    until('P3', () => olm().phase === 3, 150);
    const before = its().length;
    until('its first swings there', () => its().length > before + 2, 60);
    expect(made(before)).toEqual([opens, opens, scythe]);
  });
});

describe('the hand it is on', () => {
  /** What each role saw a little into it. */
  let seen: readonly OlmPartnerView[];
  beforeAll(() => {
    clearResolvedArenaConfigs();
    const { minds, npc, until, advance } = staged(BOTH, { olmStartPhase: '3' });
    until('the hands', () => HANDS.every((id) => npc(id)?.alive === true), 40);
    advance(4);
    seen = minds.map(({ views }) => views[views.length - 1]);
  });
  type Party = OlmPartnerView['party'];
  /** The hand each role fights with this much of them left, by the prayer it lights; one with nothing left is down. */
  const goes = (
    mage: number,
    melee: number,
    { phase = 3, party, options }: { phase?: OlmPhase; party?: readonly Party[]; options?: OptionChoices } = {},
  ) =>
    [olmHeadRunner, olmMeleeHand].map(({ create }, index) => {
      const view = seen[index];
      const npcs = view.npcs.filter(({ id }) => id !== (melee === 0 ? HANDS[0] : mage === 0 ? HANDS[1] : null));
      const clicks = create({}, index === 1 ? options : undefined).decide({
        ...{
          ...view,
          party: party?.[index] ?? view.party,
          phase,
          npcs,
          health: { mage, melee },
          clenched: false,
          hurtsFrom: null,
        },
        self: { ...view.self, boosts: [] },
      });
      const [lit] = clicks.flatMap((input) =>
        input.kind === 'action' && input.action.type === 'offensivePrayer' ? [input.action.prayer] : [],
      );
      return lit === PrayerType.Piety ? 'melee' : lit === PrayerType.Augury ? 'mage' : null;
    });

  it('in P3 each leaves a hand that is nearly down until the other is, so that both fall together', () => {
    expect(goes(1, 1)).toEqual(['mage', 'melee']);
    expect(goes(0.1, 0.5)).toEqual(['melee', 'melee']);
    expect(goes(0.5, 0.1)).toEqual(['mage', 'mage']);
    expect(goes(0.1, 0.1)).toEqual(['mage', 'melee']);
    // With one down, all are on what is left.
    expect(goes(0, 0.5)).toEqual(['melee', 'melee']);
    expect(goes(0.5, 0)).toEqual(['mage', 'mage']);
  });

  it('and only there', () => {
    expect(goes(0.1, 0.5, { phase: 2 })).toEqual(['mage', 'melee']);
    expect(goes(0.5, 0.1, { phase: 2 })).toEqual(['mage', 'melee']);
  });

  /** A team of three, and with another player one of four. */
  const teams = () =>
    [3, 4].map((size) => seen.map(({ party }) => [...party, { ...party[0], id: 'partner:3' }].slice(0, size - 1)));

  it('is the Melee Hand first in a team of three or four, in every phase', () => {
    for (const party of teams())
      for (const phase of [1, 2, 3] as const) expect(goes(1, 1, { phase, party })).toEqual(['mage', 'melee']);
  });

  it('is the Mage Hand first with that switched off, until it is down or, in P3, low', () => {
    const options = { meleeHandFirst: false };
    for (const party of teams()) {
      for (const phase of [1, 2, 3] as const) {
        expect(goes(1, 1, { phase, party, options })).toEqual(['mage', 'mage']);
        expect(goes(0, 1, { phase, party, options })).toEqual(['melee', 'melee']);
      }
      expect(goes(0.1, 0.5, { phase: 2, party, options })).toEqual(['mage', 'mage']);
      expect(goes(0.1, 0.5, { party, options })).toEqual(['melee', 'melee']);
      expect(goes(0.1, 0.1, { party, options })).toEqual(['mage', 'mage']);
    }
  });

  it('with one of three dead, the two left are a duo, on the Mage Hand first', () => {
    const party = seen.map((view) => view.party.map((one, index) => (index === 0 ? { ...one, alive: false } : one)));
    expect(goes(1, 1, { phase: 2, party })).toEqual(['mage', 'mage']);
    expect(goes(1, 1, { party })).toEqual(['mage', 'mage']);
    expect(goes(0.1, 0.5, { party })).toEqual(['melee', 'melee']);
    expect(goes(0.1, 0.1, { party })).toEqual(['mage', 'mage']);
  });
});

describe('in a duo', () => {
  it.each([
    '1',
    '2',
  ] as const)('kills the Mage Hand first in P%s, so that he turns to its side on every loop', (olmStartPhase) => {
    const { partners, beats } = fight({
      ...{ team: [meleeHand], userRole: runner(), mechanics: { olmStartPhase }, maxTicks: 80 },
    });
    const both = beats.filter(({ open }) => open);
    // Hit, the Melee Hand would clench and be open for few of these.
    expect(both.length).toBeGreaterThan(12);
    const left = both.filter(({ to }) => to === 'LEFT').length;
    expect(left / both.length).toBeGreaterThan(0.4);
    expect(both.every(({ rows }, index) => index < 3 || rows[1] >= ROW_OFFSET.meleeFar - 1)).toBe(true);
    expect(partners[0].attacks.made).toBeGreaterThan(8);
  });

  it('goes to the Melee Hand once the Mage Hand is down', () => {
    const { npc, until, swings, cut } = staged([meleeHand], { olmStartPhase: '2', olmSpecials: false });
    until('its first swings', () => swings.length > 2, 40);
    expect(swings.every(({ at }) => at === OLM_RIGHT_CLAW_ACTOR_ID)).toBe(true);
    cut(OLM_RIGHT_CLAW_ACTOR_ID, 0.01);
    until('the Mage Hand down', () => npc(OLM_RIGHT_CLAW_ACTOR_ID)?.alive !== true, 40);
    until('the Melee Hand', () => swings.at(-1)?.at === OLM_LEFT_CLAW_ACTOR_ID, 20);
    expect(swings.at(-1)).toMatchObject({ weapon: MAUL, special: true });
  });
});

describe('with nobody to lead him', () => {
  it('crosses between its swings, and is hit by less', () => {
    const { beats, partners } = fight({
      team: [meleeHand],
      user: idle(),
      mechanics: { olmStartPhase: '2' },
      maxTicks: 140,
    });
    // It trusts somebody to cross for the first three loops.
    const [trusting, leading] = [beats.slice(0, 12), beats.slice(14)];
    const share = (some: typeof beats) => some.filter((beat) => beat.seen[1]).length / some.length;
    expect(share(leading)).toBeLessThan(share(trusting));
    expect(leading.some(({ rows }) => rows[1] < 0)).toBe(true);
    expect(partners[0].attacks.made).toBeGreaterThan(18);
  });
});
