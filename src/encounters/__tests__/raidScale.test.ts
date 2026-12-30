import { describe, expect, it } from 'vitest';
import { GREAT_OLM_KIND } from '../greatOlm/constants';
import { ENCOUNTER_CORE_MODULES, encounterControlsForKind, encounterKindsOf } from '../modules';
import { chosenRaidScale, effectiveRaidScale, RAID_SCALE_KEY } from '../raidScale';
import { encounterRegistry } from '../registry';
import { composeRouteQuery, encounterRouteMechanics } from '../routeQuery';

const MAX = 5;

describe('the chosen raid scale', () => {
  it('is a whole number up to the encounter’s largest', () => {
    expect(['1', '2', '3', '4', '5'].map((value) => chosenRaidScale({ [RAID_SCALE_KEY]: value }, MAX))).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(chosenRaidScale({ [RAID_SCALE_KEY]: '6' }, 7)).toBe(6);
  });

  it.each([
    undefined,
    '',
    '0',
    '6',
    '99999999999999999999',
    '-2',
    '+2',
    '2.5',
    '2.0',
    '02',
    '2e0',
    '0x2',
    ' 2',
    '2 ',
  ])('is Auto for %j', (value) => {
    expect(chosenRaidScale({ [RAID_SCALE_KEY]: value }, MAX)).toBeNull();
  });

  it.each([2, true, null, 'auto', {}])('is Auto for a stored %j', (value) => {
    expect(chosenRaidScale({ [RAID_SCALE_KEY]: value } as never, MAX)).toBeNull();
  });
});

describe('the raid scale of a run', () => {
  it('is the larger of the choice and the players, for every size of either', () => {
    for (const players of [1, 2, 3, 4, 5]) {
      expect(effectiveRaidScale({}, players, MAX)).toBe(players);
      expect(effectiveRaidScale({ [RAID_SCALE_KEY]: '6' }, players, MAX)).toBe(players);
      for (const chosen of [1, 2, 3, 4, 5]) {
        expect(effectiveRaidScale({ [RAID_SCALE_KEY]: String(chosen) }, players, MAX)).toBe(Math.max(players, chosen));
      }
    }
  });
});

describe('an encounter with a raid scale', () => {
  const scaled = ENCOUNTER_CORE_MODULES.flatMap(encounterKindsOf).flatMap((kind) => {
    const maxScale = encounterControlsForKind(kind)?.maxRaidScale;
    return maxScale === undefined ? [] : [{ kind, maxScale }];
  });

  it('is the Great Olm, up to 7, and never Yama', () => {
    expect(scaled).toContainEqual({ kind: GREAT_OLM_KIND, maxScale: 7 });
    expect(scaled.filter(({ kind }) => kind.startsWith('yama'))).toEqual([]);
  });

  it.each(scaled)('$kind keeps it with the run, has room for its party and opens on Auto', ({ kind, maxScale }) => {
    const encounter = encounterRegistry.create(kind);
    expect(encounter.runStartMechanicsKeys).toContain(RAID_SCALE_KEY);
    expect(maxScale).toBeGreaterThanOrEqual(1 + (encounter.maxPartners ?? 0));
    expect(encounter.getDefaultMechanicsConfig()).not.toHaveProperty(RAID_SCALE_KEY);
  });
});

describe('?scale=', () => {
  const written = (mechanics: Parameters<typeof composeRouteQuery>[1]) =>
    composeRouteQuery(GREAT_OLM_KIND, mechanics, { params: [], query: '' }).query;

  it('opens on the scale it names and is written back, only when one is chosen', () => {
    expect(encounterRouteMechanics(GREAT_OLM_KIND, '?scale=5')).toEqual({ [RAID_SCALE_KEY]: '5' });
    expect(written({ [RAID_SCALE_KEY]: '5' })).toBe('scale=5');
    expect(written({})).toBe('');
    expect(written({ [RAID_SCALE_KEY]: '8' })).toBe('');
  });

  it('leaves the saved scale alone when absent, and is Auto when unreadable', () => {
    expect(encounterRouteMechanics(GREAT_OLM_KIND, '?popout=1')).toBeNull();
    for (const bad of ['8', '0', 'big', '']) {
      const asked = encounterRouteMechanics(GREAT_OLM_KIND, `?scale=${bad}`);
      expect({ [RAID_SCALE_KEY]: '5', ...asked }[RAID_SCALE_KEY]).toBeUndefined();
    }
  });
});
