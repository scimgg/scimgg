import { beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../../core/constants';
import { PartnerJudge } from '../../../../core/partners/judge';
import { type PartnerControllerInstance, partnerRole } from '../../../../core/partners/partner';
import { PrayerType } from '../../../../types/simulation';
import type { FightRole } from '../../../partnerFight';
import { OLM_TEAM_LOOPS } from '../../__tests__/fixtures/olmTeamRolesCapture';
import { restoreArenaGlobalsAfterEach } from '../../__tests__/olmTestHelpers';
import { lateralOffset, OLM_ENTRANCE_Y } from '../../constants';
import { olmCertification } from '../certification';
import { olmHeadRunner } from '../headRunner';
import type { OlmPartnerView } from '../view';
import { type Beat, fight, idle, runner, staged, thumbPlayer, user } from './olmTeamFight';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

describe('fights the whole way', () => {
  // Beside a Melee Hand, from P1 on, it does in `olmMeleeHand.test.ts`.
  it('or dies, and is scored on the tick it did', () => {
    const lastTicks: [number, boolean][] = [];
    const spy = vi.spyOn(PartnerJudge.prototype, 'observeDeath').mockImplementation(({ state, self }) => {
      lastTicks.push([state.currentTick, self.actor.alive]);
    });
    const role = partnerRole(olmCertification.support, olmHeadRunner.id);
    const { loadout } = role;
    const inPlace = { configurable: true, enumerable: true, writable: true };
    const gear = (role.switchesTo?.() ?? []).flatMap(({ worn }) => Object.values(worn));
    const inventory = loadout.inventory.map((item) => (item !== null && gear.includes(item.id) ? item : null));
    Object.defineProperty(role, 'loadout', { ...inPlace, value: { ...loadout, inventory } });
    onTestFinished(() => void Object.defineProperty(role, 'loadout', { ...inPlace, value: loadout }));
    const { user: score, partners } = fight({
      ...{ team: [runner()], user: idle(), mechanics: { olmStartPhase: 'head' }, seed: 2, maxTicks: 220 },
    });
    spy.mockRestore();
    expect(score.outcome).not.toBe('died');
    expect(partners[0].outcome).toBe('died');
    expect(lastTicks).toEqual([[partners[0].ticks, false]]);
  });

  it('in the user’s place, alone', () => {
    const { user: score } = fight({ team: [], mechanics: { olmStartPhase: 'head', infiniteHealth: false } });
    expect(score).toMatchObject({ outcome: 'victory', inputs: { illegal: 0 } });
  });

  it('wherever the user stands: it keeps attacking and stays out of the head’s sight when it can', () => {
    for (const row of [-6, 0, 3]) {
      const stands = user(({ self }) =>
        self.actor.position[1] === 44 - row || self.walkTarget !== null ? [] : [{ kind: 'walk', to: [36, 44 - row] }],
      );
      const { partners, beats } = fight({
        ...{ team: [runner(false)], user: stands, mechanics: { olmStartPhase: '2' }, maxTicks: 100 },
      });
      expect(partners[0].attacks.made, `row ${row}`).toBeGreaterThan(14);
      const seen = beats.filter((beat) => beat.seen[1]).length;
      expect(seen / beats.length, `row ${row}`).toBeLessThan(0.7);
    }
  });
});

it('two of them run side by side, each in a lane of its own', () => {
  const { minds, advance } = staged([runner(false), runner(false)], { olmStartPhase: '2', olmSpecials: false });
  advance(24);
  const [first, second] = minds.map(({ views }) => views.map(({ self }) => self.tile));
  // Once there, they keep them.
  for (const [index, [x, y]] of first.entries()) {
    if (index > 5) expect(second[index], `view ${index}`).toEqual([x - 2, y]);
  }
});

describe('setting the head', () => {
  const P2 = { olmStartPhase: '2' } as const;
  const loops = (team: readonly FightRole[], maxTicks: number) =>
    fight({ seed: 2, team, user: thumbPlayer(), mechanics: P2, maxTicks }).beats.filter(({ open }) => open);
  /** One runner who sets the head. */
  let on: readonly Beat[] = [];
  beforeAll(() => {
    clearResolvedArenaConfigs();
    on = loops([runner()], 230);
  });
  /** Ticks each look at the Mage Hand's side lasted. */
  const looksLeft = (beats: readonly Beat[]): number[] =>
    beats.flatMap((beat, index) => {
      if (beat.from === 'LEFT' || beat.to !== 'LEFT') return [];
      const away = beats.slice(index + 1).find(({ from, to }) => from === 'LEFT' && to !== 'LEFT');
      return away === undefined ? [] : [away.tick - beat.tick];
    });
  const mean = (numbers: readonly number[]) => numbers.reduce((sum, each) => sum + each, 0) / numbers.length;
  const castShare = (beats: readonly Beat[]) => {
    const specials = beats.filter(({ step }) => step === 3);
    return specials.filter(({ cast }) => cast).length / specials.length;
  };

  it('keeps him looking for one attack, and most of the Melee Hand’s specials away', () => {
    const off = loops([runner(false)], 230);
    // Recorded: 8 ticks with somebody setting, 4 with nobody.
    expect(mean(looksLeft(on))).toBeGreaterThanOrEqual(8);
    expect(mean(looksLeft(off))).toBe(4);
    expect(castShare(on)).toBeLessThan(0.5);
    expect(castShare(off)).toBeGreaterThan(0.8);
    // Told not to, it is never still there for the attack.
    expect(off.filter(({ step, from, seen }) => step % 2 === 0 && from === 'LEFT' && seen[1])).toEqual([]);
  });

  it('stands where recorded setters do, action for action', () => {
    const recorded = new Map<string, Set<number>>();
    for (const { players, setter, side, ticks } of OLM_TEAM_LOOPS) {
      for (const [index, [tick, , head]] of ticks.entries()) {
        if (setter === undefined || tick % 4 !== 0 || head === null || index === 0) continue;
        // Recorded tiles are held as a tick ends; he looks at where they began it.
        const tile = ticks[index - 1][1][players.indexOf(setter)];
        if (tile === null) continue;
        const at = recorded.get(head) ?? new Set();
        recorded.set(head, at.add(lateralOffset(side, tile[1])));
      }
    }
    const NAMES = { LEFT: 'L', MIDDLE: 'M', RIGHT: 'R' } as const;
    const steady = on.slice(on.findIndex(({ step, to }) => step === 1 && to === 'LEFT'));
    expect(steady.length).toBeGreaterThan(8);
    for (const { from, to, rows, tick } of steady) {
      const head = from === to ? NAMES[from] : `${NAMES[from]}${NAMES[to]}`;
      const at = recorded.get(head);
      if (at === undefined || head === 'L') continue;
      expect([...at], `${head} on ${tick}`).toContain(rows[1]);
    }
    // The attack he is set with finds it on the centre row, a step from being across.
    const set = steady.filter(({ from, to, step }) => step === 2 && from === 'LEFT' && to === 'LEFT');
    expect(set.length).toBeGreaterThan(1);
    expect(new Set(set.map(({ rows }) => rows[1]))).toEqual(new Set([0]));
  });

  /** Who was in his sight for each attack looking LEFT, by roster place. */
  const stayed = (beats: readonly Beat[]) =>
    beats
      .filter(({ step, from }) => step % 2 === 0 && from === 'LEFT')
      .map(({ seen }) => seen.flatMap((is, index) => (is ? [index] : [])));

  it('is one runner’s job, however many would: all stay at a phase’s first turn, then the first of them', () => {
    const turns = stayed(loops([runner(), runner()], 120));
    expect(turns[0]).toEqual([1, 2]);
    expect(turns.length).toBeGreaterThan(4);
    expect(new Set(turns.slice(1).map(String))).toEqual(new Set(['1']));
  });

  it('leaves the others crossing at once', () => {
    const turns = stayed(loops([runner(false), runner()], 120));
    expect(turns.length).toBeGreaterThan(4);
    expect(new Set(turns.map(String))).toEqual(new Set(['2']));
  });

  it('is left to a user who does it', () => {
    // The user's own character runs, and sets, as the role does.
    const { beats } = fight({ team: [runner()], userRole: runner(), mechanics: P2, maxTicks: 180 });
    const turns = stayed(beats.filter(({ open }) => open));
    expect(turns[0]).toEqual([0, 1]);
    expect(turns.length).toBeGreaterThan(3);
    expect(new Set(turns.slice(1).map(String))).toEqual(new Set(['0']));
  });
});

// That it is told nothing more than a teammate could see is held in `olmMeleeHand.test.ts`, where both roles are.
describe('its own potions', () => {
  it('are not drunk again before they are out', () => {
    const { advance, minds } = staged([runner()], { olmStartPhase: '2', infiniteStamina: false });
    advance(90);
    const [{ views, inputs }] = minds;
    const OVERLOAD = [20993, 20994, 20995, 20996];
    const doses = inputs.flatMap((clicks, index) =>
      clicks.flatMap((input) => {
        if (input.kind !== 'action' || input.action.type !== 'itemAction') return [];
        const { inventory, timers } = views[index].self;
        const id = inventory[input.action.inventoryIndex]?.id ?? 0;
        return OVERLOAD.includes(id) ? [timers.overloadTicks] : [];
      }),
    );
    expect(doses).toEqual([0]);
    expect(views.at(-1)?.self.timers.overloadTicks).toBeGreaterThan(100);
    expect(Math.min(...views.map(({ self }) => self.runEnergy))).toBeLessThan(100);
  });
});

describe('protection prayers', () => {
  let view: OlmPartnerView;
  let actsOn = 0;
  beforeAll(() => {
    clearResolvedArenaConfigs();
    const { minds, until } = staged([runner()], { olmStartPhase: '2' });
    const [{ views }] = minds;
    until('an attack due', () => views[views.length - 1].head?.attackDue === true, 40);
    view = views[views.length - 1];
    actsOn = view.head?.actsOn ?? 0;
  });
  const prays = (changes: Partial<OlmPartnerView>) =>
    olmHeadRunner
      .create()
      .decide({ ...view, self: { ...view.self, protection: null }, ...changes })
      .flatMap((input) =>
        input.kind === 'action' && input.action.type === 'protectionPrayer' ? [input.action.prayer] : [],
      );

  it('are against the style last seen', () => {
    expect(prays({ autoStyle: 'range', spheres: [] })).toEqual([PrayerType.ProtectRange]);
    expect(prays({ autoStyle: 'magic', spheres: [] })).toEqual([PrayerType.ProtectMagic]);
  });

  it('are against a Prayer Sphere that lands first, and the first of two', () => {
    const melee = { style: 'melee', lands: actsOn - 1 } as const;
    const magic = { style: 'magic', lands: actsOn + 3 } as const;
    expect(prays({ autoStyle: 'range', spheres: [magic, melee] })).toEqual([PrayerType.ProtectMelee]);
    expect(prays({ autoStyle: 'range', spheres: [magic] })).toEqual([PrayerType.ProtectRange]);
  });

  it('are not clicked while lightning holds them off', () => {
    expect(prays({ prayersFrom: view.tick + 5 })).toEqual([]);
  });
});

describe('the Mystical Barrier', () => {
  it('is waited at until the user goes through, which is what wakes Olm', () => {
    let after = 0;
    const late = user(() => []);
    const waits: PartnerControllerInstance = {
      observe: (tick) => {
        after = tick.state.currentTick;
        late.observe(tick);
      },
      decide: () => (after < 15 ? [] : late.decide()),
    };
    const rows: number[] = [];
    const watched: PartnerControllerInstance = {
      observe: (tick) => {
        rows.push(tick.state.partners?.[0]?.position[1] ?? 0);
        waits.observe(tick);
      },
      decide: () => waits.decide(),
    };
    const { partners } = fight({ team: [runner()], user: watched, maxTicks: 60 });
    expect(Math.max(...rows.slice(0, 15))).toBeLessThan(OLM_ENTRANCE_Y);
    expect(Math.max(...rows)).toBeGreaterThanOrEqual(OLM_ENTRANCE_Y);
    expect(partners[0].inputs).toMatchObject({ illegal: 0, withoutEffect: 0 });
  });

  it('is gone through at once when there is nobody to wait for', () => {
    const { user: score } = fight({ team: [], maxTicks: 45 });
    expect(score.attacks.made).toBeGreaterThan(3);
  });
});
