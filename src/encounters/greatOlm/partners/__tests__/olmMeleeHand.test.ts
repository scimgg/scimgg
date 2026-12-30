import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import type { PartnerTick } from '../../../../core/partners/observation';
import { type PartnerControllerInstance, partnerRole } from '../../../../core/partners/partner';
import { OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../../npcs/olm/constants';
import type { FightRole } from '../../../partnerFight';
import { OLM_TEAM_LOOPS } from '../../__tests__/fixtures/olmTeamRolesCapture';
import { restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import { lateralOffset, type OlmPhase } from '../../constants';
import { ROW_OFFSET } from '../headPlan';
import { olmHeadRunner } from '../headRunner';
import { olmPartners } from '../index';
import { olmMeleeHand } from '../meleeHand';
import { fight, idle, misleading, olmOf, runner, thumbPlayer, watch } from './olmTeamFight';

/** Many decisions each, on a machine that may be busy with other suites. */
vi.setConfig({ testTimeout: 60_000 });
restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const meleeHand: FightRole = { roleId: olmMeleeHand.id };

interface Swing {
  readonly tick: number;
  readonly at: string;
  /** The row it stood on, the Melee Hand's side positive. */
  readonly row: number;
  readonly phase: OlmPhase;
  /** As the swing was made: the hand was closed, or had been shown to be healing for a tick. */
  readonly clenched: boolean;
  readonly healing: boolean;
  readonly mageHandUp: boolean;
}

/** Plays `inner` in the user's place and notes every swing of the partner in `slot`, and every hand that came back. */
function watching(inner: PartnerControllerInstance, slot: number) {
  const swings: Swing[] = [];
  let before: ReturnType<typeof olmOf> | null = null;
  let regained = 0;
  const character: PartnerControllerInstance = {
    observe: (tick: PartnerTick) => {
      const olm = olmOf(tick);
      const actor = tick.state.partners?.[slot - 1];
      for (const event of tick.events) {
        if (event.type !== 'attack_started' || event.sourceId !== `partner:${slot}` || !actor || !before) continue;
        swings.push({
          ...{ tick: tick.state.currentTick, at: String(event.targetId), phase: olm.phase },
          row: lateralOffset(olm.side, actor.position[1]),
          clenched: before.leftClaw.state === 'clenched',
          healing: before.leftClaw.autoHealTicks > 1,
          mageHandUp: before.rightClaw.state === 'active',
        });
      }
      for (const claw of ['leftClaw', 'rightClaw'] as const) {
        if (before?.[claw].state === 'crippled' && olm[claw].state === 'active') regained += 1;
      }
      before = olm;
      inner.observe(tick);
    },
    decide: () => inner.decide(),
  };
  return { character, swings, regained: () => regained };
}

type Fought = ReturnType<typeof fight>;
/** Won, with nobody dead or hit by what it could have avoided. */
function expectFoughtWell({ user: score, partners, avoidable }: Fought): void {
  expect(score.outcome).toBe('victory');
  expect(avoidable.flat()).toEqual([]);
  for (const partner of partners) {
    expect(partner.outcome).not.toBe('died');
    expect(partner.inputs.illegal).toBe(0);
    expect(partner.attacks.made).toBeGreaterThan(15);
  }
}

/** A team beside a user who does nothing, its last watched: played by the first test that asks, and then only read. */
const PLAYED = new Map<string, ReturnType<typeof playBeside>>();
function playBeside(team: readonly FightRole[], olmStartPhase: string, seed: number, maxTicks?: number) {
  const { character, swings, regained } = watching(idle(), team.length);
  const fought = fight({ seed, team, user: character, mechanics: { olmStartPhase }, maxTicks });
  return { fought, swings, regained: regained() };
}
function played(...how: Parameters<typeof playBeside>): ReturnType<typeof playBeside> {
  const key = JSON.stringify(how);
  const known = PLAYED.get(key) ?? playBeside(...how);
  PLAYED.set(key, known);
  return known;
}
/** Alone for the first loops of P2, a clench among them. */
const alone = (seed: number) => played([meleeHand], '2', seed, 230);
const P3_SEEDS = [1, 2];
const beside = (team: readonly FightRole[]) => P3_SEEDS.map((seed) => played(team, '3', seed));

describe('fights the whole way', () => {
  it.each([
    ['1', 'east', 'a user who does nothing', idle, [meleeHand]],
    ['1', 'west', 'a user on the same hand', thumbPlayer, [runner(), meleeHand]],
    ['head', 'west', 'a user who does nothing', idle, [meleeHand, meleeHand]],
  ] as const)('from phase %s on the %s wall, beside %s', (olmStartPhase, olmSide, _who, user, team) => {
    expectFoughtWell(fight({ ...{ team, user: user(), mechanics: { olmStartPhase, olmSide }, maxTicks: 2500 } }));
  });

  it('beside a user on the Mage Hand', () => {
    const { user: score, partners } = fight({
      ...{ team: [meleeHand], userRole: runner(), mechanics: { olmStartPhase: '3' } },
    });
    expect(score.outcome).toBe('victory');
    expect(partners[0]).toMatchObject({ outcome: 'victory', inputs: { illegal: 0 } });
  });

  it('in the user’s place, alone', () => {
    const { user: score } = fight({
      ...{ team: [], userRole: meleeHand, mechanics: { olmStartPhase: 'head', infiniteHealth: false } },
    });
    expect(score).toMatchObject({ outcome: 'victory', inputs: { illegal: 0 } });
  });
});

describe('beside runners', () => {
  // A trio as recorded: two run, one of whom sets the head, and one is on the Melee Hand.
  let beats: Fought['beats'] = [];
  let swings: readonly Swing[] = [];
  beforeAll(() => {
    clearResolvedArenaConfigs();
    const seen = watching(partnerRole(olmPartners, olmHeadRunner.id).create({}, { setsHead: true }), 2);
    const trio = fight({
      ...{ team: [runner(false), meleeHand], user: seen.character, mechanics: { olmStartPhase: '2' }, maxTicks: 230 },
    });
    beats = trio.beats.filter(({ open }) => open);
    swings = seen.swings.filter(({ phase, mageHandUp }) => phase === 2 && mageHandUp);
  });

  it('starts on the Melee Hand and hits it from the rows recorded thumb players do', () => {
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
    expect(swings[0].at).toBe(OLM_LEFT_CLAW_ACTOR_ID);
    const rows = swings.filter(({ at }) => at === OLM_LEFT_CLAW_ACTOR_ID).map(({ row }) => row);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.filter((row) => recorded.has(row)).length / rows.length).toBeGreaterThan(0.9);
  });

  it('stays out of the middle’s view, so that he turns for the runner', () => {
    const drawsHim = beats.filter(({ rows }) => rows[2] < ROW_OFFSET.meleeFar);
    expect(drawsHim.length / beats.length).toBeLessThan(0.1);
    expect(beats.some(({ to }) => to === 'LEFT')).toBe(true);
  });
});

describe('a hand that cannot be hurt', () => {
  it('is left alone while it is clenched, and the Mage Hand hit instead', () => {
    let closed = 0;
    for (const seed of [1, 2]) {
      const { swings } = alone(seed);
      const during = swings.filter(({ clenched }) => clenched);
      closed += during.length;
      expect(new Set(during.map(({ at }) => at))).toEqual(new Set([OLM_RIGHT_CLAW_ACTOR_ID]));
      // Then it goes back to its own.
      const last = during[during.length - 1].tick;
      const after = swings.find(({ tick, clenched, phase }) => tick > last && !clenched && phase === 2);
      if (after !== undefined) expect(after.at).toBe(OLM_LEFT_CLAW_ACTOR_ID);
    }
    // 44 ticks of a 5-tick staff each time.
    expect(closed).toBeGreaterThan(15);
  });

  it('is left alone while it heals', () => {
    let instead = 0;
    for (const { swings } of beside([runner(), meleeHand])) {
      const during = swings.filter(({ healing }) => healing);
      instead += during.length;
      expect(during.filter(({ at }) => at === OLM_LEFT_CLAW_ACTOR_ID)).toEqual([]);
    }
    expect(instead).toBeGreaterThan(4);
  });
});

describe('P3', () => {
  it.each([
    ['a runner', [runner(), meleeHand]],
    ['nobody else', [meleeHand]],
  ] as const)('is won with %s, both hands brought down together', (_who, team) => {
    for (const { fought, regained } of beside(team)) {
      expectFoughtWell(fought);
      expect(regained).toBeLessThanOrEqual(1);
    }
  });
});

describe('with nobody to lead him', () => {
  it('crosses between its swings, and is hit by less', () => {
    const { beats, partners } = alone(1).fought;
    // It trusts somebody to cross for the first three loops.
    const [trusting, leading] = [beats.slice(0, 12), beats.slice(14)];
    const share = (some: typeof beats) => some.filter((beat) => beat.seen[1]).length / some.length;
    expect(share(leading)).toBeLessThan(share(trusting));
    expect(leading.some(({ rows }) => rows[1] < 0)).toBe(true);
    expect(partners[0].attacks.made).toBeGreaterThan(25);
  });
});

describe('what it knows', () => {
  it('is only what a teammate could see, as plain data', () => {
    const settings = { olmStartPhase: '1', olmSide: 'random' } as const;
    const { mislead, hidden } = misleading();
    expect(watch(olmMeleeHand, settings, 150, mislead, true)).toEqual(watch(olmMeleeHand, settings, 150));
    expect(hidden()).toBeGreaterThan(3);
  });
});
