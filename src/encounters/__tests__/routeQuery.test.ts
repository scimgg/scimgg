import { describe, expect, it } from 'vitest';
import { replaceRouteQuery } from '../../hooks/useRouting';
import { VARDORVIS_START_PHASE_KEY } from '../../types/vardorvis';
import { DUKE_KIND, VARDORVIS_KIND } from '../catalog';
import { ENCOUNTER_CORE_MODULES } from '../modules';
import {
  composeRouteQuery,
  ENCOUNTER_ROUTE_QUERY_PARAMS,
  encounterRouteMechanics,
  hasEncounterRouteQuery,
} from '../routeQuery';
import { VARDORVIS_CONTROLS, vardorvisStartHp } from '../vardorvis/controls';
import { VERZIK_START_KEY, VERZIK_WEBS_HP_KEY } from '../verzik/VerzikEncounter';

const codec = VARDORVIS_CONTROLS.routeQuery;
const read = (search: string) => codec?.read(new URLSearchParams(search)) ?? null;
const phaseOf = (search: string) => read(search)?.[VARDORVIS_START_PHASE_KEY];
const INFERNO = { params: ['wave', 'setup'], query: 'wave=42' } as const;

describe('Vardorvis start query', () => {
  it('reads ?phase= for every phase', () => {
    for (const phase of ['full', 'heads', 'pairs', 'enrage']) expect(phaseOf(`?phase=${phase}`)).toBe(phase);
  });

  it('reads ?hp= as a percent of his health, over ?phase= when both are present', () => {
    expect(phaseOf('?hp=25')).toBe('25%');
    expect(vardorvisStartHp(phaseOf('?hp=25'))).toBe(350);
    expect(phaseOf('?phase=enrage&hp=25')).toBe('25%');
    expect(phaseOf('?hp=1')).toBe('1%');
    expect(phaseOf('?hp=100')).toBe('full');
  });

  it('falls back to full for an invalid value, and never throws', () => {
    for (const search of [
      '?phase=bogus',
      '?phase=',
      '?hp=0',
      '?hp=101',
      '?hp=abc',
      '?hp=2.5',
      '?hp=-5',
      '?hp=%E0%A4%A',
    ]) {
      expect(() => read(search)).not.toThrow();
      expect(phaseOf(search), search).toBe('full');
    }
    // An unreadable percent leaves a readable phase in charge.
    expect(phaseOf('?phase=pairs&hp=abc')).toBe('pairs');
  });

  it('reads nothing from an address without its parameters', () => {
    expect(read('')).toBeNull();
    expect(read('?popout=1&wave=12')).toBeNull();
  });

  it('writes the chosen start, and nothing for a full start', () => {
    const write = (value: string | undefined) => codec?.write({ [VARDORVIS_START_PHASE_KEY]: value }) ?? '';
    expect(write('enrage')).toBe('phase=enrage');
    expect(write('heads')).toBe('phase=heads');
    expect(write('25%')).toBe('hp=25');
    expect(write('full')).toBe('');
    expect(write(undefined)).toBe('');
    expect(write('bogus')).toBe('');
  });

  it('round-trips every start through the address', () => {
    for (const value of ['heads', 'pairs', 'enrage', '25%', '1%', '99%']) {
      const query = codec?.write({ [VARDORVIS_START_PHASE_KEY]: value }) ?? '';
      expect(phaseOf(`?${query}`)).toBe(value);
    }
  });
});

describe('Verzik start query', () => {
  it('keeps an unqualified address on Phase 2 even if Phase 3 was saved', () => {
    const search = '?popout=1';
    const savedMechanics = { [VERZIK_START_KEY]: 'phase-three', zealPrayer: false };
    const mechanics = { ...savedMechanics, ...encounterRouteMechanics('verzik', search) };
    expect(mechanics).toEqual({ [VERZIK_START_KEY]: 'phase-two-entry', zealPrayer: false });

    const query = composeRouteQuery('verzik', mechanics, { params: [], query: '' });
    expect(replaceRouteQuery('', query)).toBe('');
    expect(replaceRouteQuery(search, query)).toBe(search);
  });

  it.each([
    ['phase-two-entry', 'phase-two-entry', ''],
    ['phase-three', 'phase-three', 'phase=phase-three'],
    ['enrage', 'enrage', 'phase=enrage'],
    // The test-only combat start opens the entry, which writes back as the plain address.
    ['phase-two-combat', 'phase-two-entry', ''],
    ['phase-four', 'phase-two-entry', ''],
  ])('reads ?phase=%s as the %s start and writes it back as %j', (value, phase, query) => {
    const mechanics = encounterRouteMechanics('verzik', `?phase=${value}`);
    expect(mechanics).toEqual({ [VERZIK_START_KEY]: phase });
    expect(composeRouteQuery('verzik', mechanics!, { params: [], query: '' }).query).toBe(query);
  });
});

describe('Verzik Webs health query', () => {
  it.each([
    ['?phase=webs', '27', 'phase=webs'],
    ['?phase=webs&hp=27', '27', 'phase=webs'],
    ['?phase=webs&hp=40', '40', 'phase=webs&hp=40'],
    ['?phase=webs&hp=0', '27', 'phase=webs'],
    ['?phase=webs&hp=low', '27', 'phase=webs'],
  ])('reads %s as %s%% and writes it back as %j', (search, hp, query) => {
    const mechanics = encounterRouteMechanics('verzik', search);
    expect(mechanics).toEqual({ [VERZIK_START_KEY]: 'webs', [VERZIK_WEBS_HP_KEY]: hp });
    expect(composeRouteQuery('verzik', mechanics!, { params: [], query: '' }).query).toBe(query);
  });

  it('leaves the saved Webs health alone and unwritten on every other phase', () => {
    expect(encounterRouteMechanics('verzik', '?phase=enrage&hp=40')).toEqual({ [VERZIK_START_KEY]: 'enrage' });
    const saved = { [VERZIK_START_KEY]: 'enrage', [VERZIK_WEBS_HP_KEY]: '40' };
    expect(composeRouteQuery('verzik', saved, { params: [], query: '' }).query).toBe('phase=enrage');
  });
});

describe('encounter route queries', () => {
  it('collects every parameter an encounter declares', () => {
    expect(ENCOUNTER_ROUTE_QUERY_PARAMS).toEqual(expect.arrayContaining(['phase', 'hp']));
    expect(new Set(ENCOUNTER_ROUTE_QUERY_PARAMS).size).toBe(ENCOUNTER_ROUTE_QUERY_PARAMS.length);
    for (const module of ENCOUNTER_CORE_MODULES) {
      for (const param of module.controls.routeQuery?.params ?? [])
        expect(ENCOUNTER_ROUTE_QUERY_PARAMS).toContain(param);
    }
  });

  it('knows which kinds declare one', () => {
    expect(hasEncounterRouteQuery(VARDORVIS_KIND)).toBe(true);
    expect(hasEncounterRouteQuery(DUKE_KIND)).toBe(false);
    expect(hasEncounterRouteQuery(null)).toBe(false);
  });

  it('reads the mechanics the address asks of the route it opens', () => {
    expect(encounterRouteMechanics(VARDORVIS_KIND, '?phase=enrage')).toEqual({ [VARDORVIS_START_PHASE_KEY]: 'enrage' });
    expect(encounterRouteMechanics(VARDORVIS_KIND, '?popout=1')).toBeNull();
    expect(encounterRouteMechanics(DUKE_KIND, '?phase=enrage')).toBeNull();
    expect(encounterRouteMechanics('no_such_kind', '?phase=enrage')).toBeNull();
  });

  it("uses the active route's own query, owning the fallback's parameters too", () => {
    const query = composeRouteQuery(VARDORVIS_KIND, { [VARDORVIS_START_PHASE_KEY]: 'enrage' }, INFERNO);
    expect(query.query).toBe('phase=enrage');
    expect(query.params).toEqual(expect.arrayContaining(['wave', 'setup', 'phase', 'hp']));
    // Arriving from an Inferno address drops its parameters and keeps the rest.
    expect(replaceRouteQuery('?wave=42&popout=1', query)).toBe('?phase=enrage&popout=1');
  });

  it("keeps the fallback's query on a route without its own, and still owns every encounter parameter", () => {
    const query = composeRouteQuery(DUKE_KIND, {}, INFERNO);
    expect(query.query).toBe('wave=42');
    expect(replaceRouteQuery('?phase=enrage&hp=25', { ...query, query: '' })).toBe('');
    expect(composeRouteQuery(null, {}, { params: [], query: '' }).query).toBe('');
  });
});
