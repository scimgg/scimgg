import { beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('fights the whole way', () => {
  it.each([
    ['1', 'east', 'a user who does nothing', idle, [meleeHand]],
    ['1', 'west', 'a user on the same hand', thumbPlayer, [runner(), meleeHand]],
    ['2', 'east', 'a user who does nothing', idle, [meleeHand, runner(), runner(false)]],
    ['3', 'west', 'a user on the same hand', thumbPlayer, [meleeHand]],
    ['3', 'east', 'a user who does nothing', idle, [runner(), meleeHand]],
    ['head', 'west', 'a user who does nothing', idle, [meleeHand, meleeHand]],
  ] as const)('from phase %s on the %s wall, beside %s', (olmStartPhase, olmSide, _who, played, team) => {
    const {
      user: score,
      partners,
      avoidable,
    } = fight({
      ...{ team, user: played(), mechanics: { olmStartPhase, olmSide }, maxTicks: 2500 },
    });
    expect(score.outcome).toBe('victory');
    expect(avoidable.flat()).toEqual([]);
    for (const partner of partners) {
      expect(partner.outcome).not.toBe('died');
      expect(partner.inputs.illegal).toBe(0);
      expect(partner.attacks.made).toBeGreaterThan(15);
    }
  });

  it('beside a user on the Mage Hand', () => {
    const { user: score, partners } = fight({
      ...{ team: [meleeHand], userRole: runner(), mechanics: { olmStartPhase: '2' } },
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
  const played = [1, 2].map((seed) => {
    const seen = watching(partnerRole(olmPartners, olmHeadRunner.id).create({}, { setsHead: true }), 2);
    const { beats } = fight({
      ...{ seed, team: [runner(false), meleeHand], user: seen.character, mechanics: { olmStartPhase: '2' } },
      maxTicks: 230,
    });
    return {
      beats: beats.filter(({ open }) => open),
      swings: seen.swings.filter(({ phase, mageHandUp }) => phase === 2 && mageHandUp),
    };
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
    for (const { swings } of played) {
      expect(swings[0].at).toBe(OLM_LEFT_CLAW_ACTOR_ID);
      const rows = swings.filter(({ at }) => at === OLM_LEFT_CLAW_ACTOR_ID).map(({ row }) => row);
      expect(rows.length).toBeGreaterThan(5);
      expect(rows.filter((row) => recorded.has(row)).length / rows.length).toBeGreaterThan(0.9);
    }
  });

  it('stays out of the middle’s view, so that he turns for the runner', () => {
    for (const { beats } of played) {
      const drawsHim = beats.filter(({ rows }) => rows[2] < ROW_OFFSET.meleeFar);
      expect(drawsHim.length / beats.length).toBeLessThan(0.1);
      expect(beats.some(({ to }) => to === 'LEFT')).toBe(true);
    }
  });
});

describe('a hand that cannot be hurt', () => {
  it('is left alone while it is clenched, and the Mage Hand hit instead', () => {
    let closed = 0;
    for (const seed of [1, 2, 3]) {
      const seen = watching(idle(), 1);
      fight({ seed, team: [meleeHand], user: seen.character, mechanics: { olmStartPhase: '2' }, maxTicks: 200 });
      const during = seen.swings.filter(({ clenched }) => clenched);
      closed += during.length;
      expect(new Set(during.map(({ at }) => at))).toEqual(new Set([OLM_RIGHT_CLAW_ACTOR_ID]));
      // Then it goes back to its own.
      const last = during[during.length - 1].tick;
      const after = seen.swings.find(({ tick, clenched, phase }) => tick > last && !clenched && phase === 2);
      if (after !== undefined) expect(after.at).toBe(OLM_LEFT_CLAW_ACTOR_ID);
    }
    // 44 ticks of a 5-tick staff each time.
    expect(closed).toBeGreaterThan(15);
  });

  it('is left alone while it heals', () => {
    let instead = 0;
    for (const seed of [1, 2, 3]) {
      const seen = watching(idle(), 2);
      fight({
        seed,
        team: [runner(), meleeHand],
        user: seen.character,
        mechanics: { olmStartPhase: '3' },
        maxTicks: 400,
      });
      const during = seen.swings.filter(({ healing }) => healing);
      instead += during.length;
      expect(during.filter(({ at }) => at === OLM_LEFT_CLAW_ACTOR_ID)).toEqual([]);
    }
    expect(instead).toBeGreaterThan(4);
  });
});

describe('P3', () => {
  it.each([
    ['a runner', idle, [runner(), meleeHand]],
    ['nobody else', idle, [meleeHand]],
  ] as const)('brings both hands down together with %s', (_who, played, team) => {
    for (const seed of [1, 2, 3]) {
      const seen = watching(played(), team.length);
      const { user: score } = fight({
        ...{ seed, team, user: seen.character, mechanics: { olmStartPhase: '3' }, maxTicks: 1500 },
      });
      expect(score.outcome, `seed ${seed}`).toBe('victory');
      expect(seen.regained(), `seed ${seed}`).toBeLessThanOrEqual(1);
    }
  });
});

describe('with nobody to lead him', () => {
  it('crosses between its swings, and is hit by less', () => {
    const seen = watching(idle(), 1);
    const { beats, partners } = fight({
      ...{ team: [meleeHand], user: seen.character, mechanics: { olmStartPhase: '2' }, maxTicks: 230 },
    });
    // It trusts somebody to cross for the first three loops.
    const [trusting, leading] = [beats.slice(0, 12), beats.slice(14)];
    const share = (some: typeof beats) => some.filter((beat) => beat.seen[1]).length / some.length;
    expect(share(leading)).toBeLessThan(share(trusting));
    expect(leading.some(({ rows }) => rows[1] < 0)).toBe(true);
    expect(partners[0].attacks.made).toBeGreaterThan(25);
  });
});

describe('what it knows', () => {
  it('is only what a teammate could see', () => {
    const settings = { olmStartPhase: '1', olmSide: 'random' } as const;
    const { mislead, hidden } = misleading();
    expect(watch(olmMeleeHand, settings, 150, mislead)).toEqual(watch(olmMeleeHand, settings, 150));
    expect(hidden()).toBeGreaterThan(3);
  });
});
