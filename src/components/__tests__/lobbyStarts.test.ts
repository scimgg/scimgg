// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../core/constants';
import type { EncounterVariant } from '../../core/encounters/types';
import { BILE_HP } from '../../encounters/duke/controls';
import { WAVE_JUMPS, waveCompositionText } from '../../encounters/inferno/waveInfo';
import { encounterControlsForKind } from '../../encounters/modules';
import { encounterRegistry } from '../../encounters/registry';
import { createSimulationEngineForNewRun } from '../../encounters/simulationEngineFactory';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import type { MechanicsConfig } from '../../types/simulation';
import { type BossCard, useEncounterCards } from '../EncounterPicker';
import { type LobbyStart, lobbyStarts, searchLobbyStarts } from '../lobbyStarts';

const cards = renderHook(() => useEncounterCards(encounterRegistry)).result.current;
const cardOf = (kind: string) => {
  const card = cards.find((entry) => entry.kind === kind);
  if (!card) throw new Error(`No card for ${kind}`);
  return card;
};
const labels = (kind: string) => lobbyStarts(cardOf(kind)).choices.map(({ label }) => label);
const waves = (last: number) => Array.from({ length: last }, (_, i) => `Wave ${i + 1}`);

const contract = (encounterKind: string, name: string, available = true): EncounterVariant => ({
  id: encounterKind,
  encounterKind,
  name,
  subtitle: `${name} terms`,
  available,
});
const fixture = (variants: EncounterVariant[]): BossCard => ({
  kind: 'fixture',
  title: 'Fixture Boss',
  description: 'A test fight.',
  subtitle: 'A test fight.',
  section: 'Bosses',
  searchText: '',
  isWorkInProgress: false,
  tutorialKind: null,
  variants,
  presentation: {},
  credits: undefined,
});

describe('lobbyStarts', () => {
  it.each([
    ['duke', 'phase', ['Opening', 'Vents', 'Bile', 'Orbs', 'Enrage'], 'Opening'],
    ['leviathan', 'phase', ['Opening', 'Tornado', 'Enrage'], 'Opening'],
    ['vardorvis', 'phase', ['Full', 'Heads', 'Pairs', 'Enrage'], 'Full'],
    ['great_olm', 'phase', ['P1', 'P2', 'P3', 'Head'], 'P1'],
    ['verzik', 'phase', ['P2', 'P3', 'Webs', 'Enrage'], 'P2'],
    ['xarpus', 'phase', ['Base', 'Enrage'], 'Base'],
    ['inferno', 'wave', waves(69), 'Wave 69'],
    ['sol_heredit', 'wave', waves(12), 'Wave 12'],
    // As the encounter words them: its control only numbers them.
    [
      'wardens',
      'phase',
      ['Last row', ...[2, 3, 4, 5, 6, 7, 8].map((rows) => `${rows} rows left`), 'Enrage'],
      'Last row',
    ],
    ['doom', 'phase', ['Opening', 'Shield', 'Burrow', 'Shockwaves'], 'Opening'],
    ['zulrah', 'rotation', ['Random', 'Rotation 1', 'Rotation 2', 'Rotation 3', 'Rotation 4'], 'Random'],
    ['bandos', 'single', ['Fight'], 'Fight'],
    [
      'yama_p3',
      'contract',
      [
        'No Contract',
        'Forfeit Breath',
        'Glyphic Attenuation',
        'Sensory Clouding',
        'Divine Severance',
        'Bloodied Blows',
      ],
      'No Contract',
    ],
  ])('lists the starts of %s in order, on its own default', (kind, type, expected, current) => {
    const starts = lobbyStarts(cardOf(kind));
    expect(starts.type).toBe(type);
    expect(labels(kind)).toEqual(expected);
    expect(starts.current.label).toBe(current);
    expect(starts.choices).toContain(starts.current);
  });

  // Zulrah alone has two settings that could be its quick start, which carries one: the rotation a run follows from its
  // first phase, by which players know the fight. Its starting phase is chosen in Configure.
  const CHOSEN_OVER_START: Readonly<Record<string, { type: string; key: string }>> = {
    zulrah: { type: 'rotation', key: 'zulrahRotation' },
  };

  it('offers every listed fight that has a start setting, with one label and one setting per choice', () => {
    for (const card of cards) {
      const { type, choices } = lobbyStarts(card);
      const chosen = CHOSEN_OVER_START[card.kind];
      const start = encounterControlsForKind(card.kind)?.mechanicsToggles.find(
        ({ label, choices: options }) => options && /^start\b/i.test(label),
      );
      if (chosen) expect(type, card.kind).toBe(chosen.type);
      else if (start) expect(['phase', 'wave'], card.kind).toContain(type);
      const key = chosen?.key ?? start?.key;
      if (key) for (const { mechanics } of choices) expect(Object.keys(mechanics ?? {}), card.kind).toEqual([key]);
      expect(new Set(choices.map(({ label }) => label)).size, card.kind).toBe(choices.length);
      for (const { mechanics } of choices) expect(Object.keys(mechanics ?? {}).length).toBeLessThanOrEqual(1);
    }
  });

  it.each<[string, Partial<MechanicsConfig>, string]>([
    ['verzik', { verzikStart: 'webs' }, 'Webs'],
    // The test-only combat start reads as P2, as Verzik's own setup shows it.
    ['verzik', { verzikStart: 'phase-two-combat' }, 'P2'],
    ['verzik', { verzikStart: 'reds' }, 'P2'],
    ['great_olm', { olmStartPhase: 'head', olmSide: 'west' }, 'Head'],
    ['great_olm', { olmStartPhase: '7' }, 'P1'],
    // A raid scale shares the address with the start on some fights, and has it alone on Olm's.
    ['great_olm', { olmStartPhase: '3', raidScale: '5' }, 'P3'],
    ['great_olm', { olmStartPhase: '7', raidScale: '5' }, 'P1'],
    ['verzik', { verzikStart: 'webs', raidScale: '4' }, 'Webs'],
    ['xarpus', { xarpusStart: 'enrage', raidScale: '4' }, 'Enrage'],
    ['duke', { dukeStartPhase: 'nothing' }, 'Opening'],
    ['doom', { doomStartPhase: 'burrow', doomStartingAcid: 'deep' }, 'Burrow'],
    ['doom', { doomStartPhase: 'enrage' }, 'Opening'],
    ['inferno', { infernoStartWave: '63' }, 'Wave 63'],
    ['inferno', { infernoStartWave: '70' }, 'Wave 69'],
    ['sol_heredit', { colosseumStartWave: '4' }, 'Wave 4'],
    ['wardens', { wardensStart: '3' }, '3 rows left'],
    ['wardens', { wardensStart: 'enrage', wardensRaidLevel: '500' }, 'Enrage'],
    ['wardens', { wardensStart: '9' }, 'Last row'],
    ['zulrah', { zulrahRotation: '3' }, 'Rotation 3'],
    ['zulrah', { zulrahRotation: '5' }, 'Random'],
    ['vardorvis', { vardorvisStartPhase: 'pairs' }, 'Pairs'],
    ['vardorvis', { vardorvisStartPhase: '100%' }, 'Full'],
    ['vardorvis', { vardorvisStartPhase: '0%' }, 'Full'],
  ])('opens %s saved with %o on %s', (kind, saved, label) => {
    const starts = lobbyStarts(cardOf(kind), saved);
    expect(starts.current.label).toBe(label);
    expect(starts.choices).toHaveLength(labels(kind).length);
  });

  it("adds a saved custom health to Vardorvis's phases, and only then", () => {
    const { choices, current } = lobbyStarts(cardOf('vardorvis'), { vardorvisStartPhase: '25%' });
    expect(choices.map(({ label }) => label)).toEqual(['Full', 'Heads', 'Pairs', 'Enrage', '25% HP']);
    expect(current).toBe(choices[4]);
    expect(current).toEqual({
      kind: 'vardorvis',
      label: '25% HP',
      mechanics: { vardorvisStartPhase: '25%' },
      available: true,
    });
    expect(labels('vardorvis')).toHaveLength(4);
  });

  it("names the Inferno's waves as its own wave picker does, and says what the others hold", () => {
    const { choices } = lobbyStarts(cardOf('inferno'));
    const landmarks = choices.flatMap(({ label, landmark }) => (landmark ? [[label, landmark]] : []));
    expect(landmarks).toEqual(WAVE_JUMPS.map(({ wave, label }) => [`Wave ${wave}`, label]));
    expect(landmarks).toEqual(
      expect.arrayContaining([
        ['Wave 63', 'Hard wave'],
        ['Wave 67', 'Jad'],
        ['Wave 68', '3 Jads'],
        ['Wave 69', 'TzKal-Zuk'],
      ]),
    );
    // The last three are what their landmarks say and nothing else.
    expect(choices.map(({ detail }) => detail)).toEqual(
      choices.map((_, i) => (i < 66 ? waveCompositionText(i + 1) : undefined)),
    );
  });

  it("names Sol Heredit's wave alone, and nothing on a fight whose labels are names already", () => {
    const named = cards
      .filter(({ kind }) => kind !== 'inferno')
      .flatMap((card) => lobbyStarts(card).choices.filter(({ landmark, detail }) => landmark || detail));
    expect(named).toEqual([
      {
        kind: 'sol_heredit',
        label: 'Wave 12',
        landmark: 'Sol Heredit',
        mechanics: { colosseumStartWave: '12' },
        available: true,
      },
    ]);
  });

  it('keeps the notes on the saved start', () => {
    expect(lobbyStarts(cardOf('inferno'), { infernoStartWave: '63' }).current).toEqual({
      kind: 'inferno',
      label: 'Wave 63',
      landmark: 'Hard wave',
      detail: waveCompositionText(63),
      mechanics: { infernoStartWave: '63' },
      available: true,
    });
  });

  it('lets a retired kind name its start over the saved one, on its own fight only', () => {
    expect(lobbyStarts(cardOf('inferno'), { infernoStartWave: '63' }, 'zuk').current.label).toBe('Wave 69');
    expect(lobbyStarts(cardOf('duke'), { dukeStartPhase: 'bile' }, 'duke_practice').current.label).toBe('Bile');
    expect(lobbyStarts(cardOf('inferno'), { infernoStartWave: '63' }, 'inferno').current.label).toBe('Wave 63');
    expect(lobbyStarts(cardOf('sol_heredit'), { colosseumStartWave: '4' }, 'zuk').current.label).toBe('Wave 4');
  });

  it('keeps the exact contract asked for', () => {
    const yama = cardOf('yama_p3');
    expect(lobbyStarts(yama, {}, 'yama_p3_forfeit_breath').current).toEqual({
      kind: 'yama_p3_forfeit_breath',
      label: 'Forfeit Breath',
      available: true,
    });
    expect(lobbyStarts(yama, {}, 'yama_p3').current.label).toBe('No Contract');
    expect(lobbyStarts(yama, {}, 'verzik').current.label).toBe('No Contract');
    expect(lobbyStarts(yama, {}, 'no_such_kind').current.label).toBe('No Contract');
  });

  it('never swaps a contract that cannot be played for one that can', () => {
    const card = fixture([contract('fixture_soon', 'Later', false), contract('fixture', 'Plain')]);
    expect(lobbyStarts(card).current).toMatchObject({ label: 'Plain', available: true });
    expect(lobbyStarts(card, {}, 'fixture_soon').current).toMatchObject({ label: 'Later', available: false });
    const closed = lobbyStarts(fixture([contract('fixture', 'Later', false)]));
    expect(closed).toMatchObject({ type: 'single', current: { kind: 'fixture', label: 'Fight', available: false } });
  });
});

describe('entering a start', () => {
  const arena = { config: getArenaConfig(), unbounded: getArenaAllowUnboundedFallback() };
  beforeEach(() => {
    arena.config = getArenaConfig();
    arena.unbounded = getArenaAllowUnboundedFallback();
  });
  afterEach(() => setArenaConfig(arena.config, arena.unbounded));

  /** A fresh run of `start` over a saved setup, as `enterEncounter` merges the two. */
  const enter = ({ kind, mechanics }: LobbyStart, saved: Partial<MechanicsConfig> = {}) =>
    createSimulationEngineForNewRun({
      encounterConfig: { kind, mechanics: { ...saved, ...mechanics } },
      enableIntro: false,
      stats: createDefaultStats(),
      inventory: createEmptyInventory(),
      equipment: {},
      combatSupplies: createEmptyCombatSupplies(),
      attackStylePerCategory: {},
      combatSeed: 7,
    }).getState();
  const choice = (kind: string, label: string, saved?: Partial<MechanicsConfig>) => {
    const start = lobbyStarts(cardOf(kind), saved).choices.find((entry) => entry.label === label);
    if (!start) throw new Error(`${kind} has no ${label}`);
    return start;
  };

  it.each([
    ['duke', 'Bile', BILE_HP],
    ['leviathan', 'Enrage', 540],
    ['vardorvis', 'Heads', 1133],
    ['vardorvis', '25% HP', 350],
  ])('opens %s at %s on %i hitpoints', (kind, label, hp) => {
    const saved = kind === 'vardorvis' ? { vardorvisStartPhase: '25%' } : undefined;
    expect(enter(choice(kind, label, saved), saved).npcs.map((npc) => npc.hp)).toContain(hp);
  });

  it('opens on the chosen wave over a saved one, and keeps the rest of the setup', () => {
    const saved = { infernoStartWave: '12', infernoWestPillarDestroyed: true };
    const state = enter(choice('inferno', 'Wave 63'), saved);
    expect(state.encounter).toMatchObject({
      kind: 'inferno',
      state: { wave: 63, startDestroyedPillars: { west: true } },
    });
    expect(enter(choice('sol_heredit', 'Wave 5')).encounter).toMatchObject({ state: { run: { wave: 5 } } });
  });

  it('starts Verzik on a different tile for Webs than for ordinary Phase 3', () => {
    const tileOf = (label: string) => enter(choice('verzik', label)).npcs[0].position;
    expect(tileOf('Webs')).not.toEqual(tileOf('P3'));
  });

  it('builds a run for every start on offer', () => {
    for (const card of cards) {
      const { choices } = lobbyStarts(card);
      const sampled = choices.length > 12 ? [choices[0], choices[62], choices[68]] : choices;
      for (const start of sampled) expect(enter(start), `${start.kind} ${start.label}`).toBeDefined();
    }
  });
});

describe('searchLobbyStarts', () => {
  const find = (query: string, from: readonly BossCard[] = cards) =>
    searchLobbyStarts(from, query).map(({ card, start }) => (start ? `${card.kind}: ${start.label}` : card.kind));

  it.each([
    ['webs', ['verzik: Webs']],
    ['verzik phase 3 webs', ['verzik: Webs']],
    ['olm head', ['great_olm: Head']],
    ['head phase', ['great_olm: Head']],
    ['heads', ['vardorvis: Heads', 'great_olm: Head']],
    ['phase 2', ['great_olm: P2', 'verzik: P2', 'xarpus: Base']],
    ['olm 3', ['great_olm: P3']],
    ['awakened enrage', ['duke: Enrage', 'leviathan: Enrage', 'whisperer: Enrage', 'vardorvis: Enrage']],
    ['souls', ['whisperer: Souls']],
    ['soul siphon', ['whisperer: Souls']],
    ['whisperer soul siphon', ['whisperer: Souls']],
    ['corrupted seeds', ['whisperer: Seeds']],
    ['zulrah rotation 2', ['zulrah: Rotation 2']],
    ['shockwaves', ['doom: Shockwaves']],
    ['doom burrow', ['doom: Burrow']],
    ['mokhaiotl shield', ['doom: Shield']],
    ['forfeit breath', ['yama_p3: Forfeit Breath']],
    ['contract of forfeit breath', ['yama_p3: Forfeit Breath']],
    ['no contract', ['yama_p3: No Contract']],
  ])('finds the exact start for "%s"', (query, expected) => {
    expect(find(query)).toEqual(expected);
  });

  it.each([
    ['63', ['inferno: Wave 63']],
    ['wave63', ['inferno: Wave 63']],
    ['inferno 63', ['inferno: Wave 63']],
    ['69', ['inferno: Wave 69']],
    ['zuk', ['inferno: Wave 69']],
    ['tzkal-zuk', ['inferno: Wave 69']],
    ['sol heredit', ['sol_heredit: Wave 12']],
    ['colosseum 5', ['sol_heredit: Wave 5']],
    ['wave 6', ['sol_heredit: Wave 6', 'inferno: Wave 6']],
    ['wave 13', ['inferno: Wave 13']],
  ])('reads "%s" as a wave', (query, expected) => {
    expect(find(query)).toEqual(expected);
  });

  it('finds every wave the Inferno names, by that name', () => {
    for (const { wave, label } of WAVE_JUMPS) expect(find(label)[0], label).toBe(`inferno: Wave ${wave}`);
  });

  it.each([
    ['hard', 63],
    ['inferno hard wave', 63],
    ['wave 63 hard', 63],
    ['jad', 67],
    ['jad wave', 67],
    ['67 jad', 67],
    ['jads', 68],
    ['3 jad', 68],
    ['three jads', 68],
    ['triple jads', 68],
    ['inferno triple jad', 68],
    ['tripel jads', 68],
    ['wave 68 jads', 68],
    ['mager', 35],
    ['magers', 35],
    ['ranger', 18],
    ['mager ranger', 50],
    ['ranger and mager', 50],
    ['tzkal zuk', 69],
  ])('takes "%s" to one named wave of the Inferno, before any other fight', (query, wave) => {
    expect(find(query)[0]).toBe(`inferno: Wave ${wave}`);
  });

  it.each(['3', 'wave 3', 'w3', '3 wave'])('reads "%s" as wave 3, never as the 3 Jads', (query) => {
    expect(find(query).slice(0, 2)).toEqual(['sol_heredit: Wave 3', 'inferno: Wave 3']);
    expect(find(query, [cardOf('inferno')])).toEqual(['inferno: Wave 3']);
  });

  // A count that no named wave has, that belongs to another wave, or that counts nothing.
  it.each([
    '2 jads',
    '67 3 jads',
    '3 magers',
    'three',
    'triple',
    'nibblers',
  ])('picks no wave of the Inferno for "%s"', (query) => {
    expect(find(query, [cardOf('inferno')])).toEqual([]);
  });

  it.each([
    ['verzik', ['verzik']],
    ['inferno', ['inferno']],
    ['the leviathan', ['leviathan']],
    ['yama phase 3', ['yama_p3']],
    ['zul-andra', ['zulrah']],
    ['zulandra', ['zulrah']],
    // Shared by several starts, so it names none of them.
    ['wave', ['sol_heredit', 'inferno']],
    ['contract', ['yama_p3']],
    ['rotation', ['zulrah']],
    // Described by a contract, not its name.
    ['purifying sigil top', ['yama_p3']],
    ['raids', ['great_olm', 'verzik', 'wardens', 'xarpus']],
    ['graardor', ['bandos']],
    ["tumeken's warden", ['wardens']],
    ['wardens', ['wardens']],
    ['doom of mokhaiotl', ['doom']],
    ['doom', ['doom']],
  ])('finds the fight alone for "%s"', (query, expected) => {
    expect(find(query)).toEqual(expected);
  });

  it.each([
    'nex',
    'cerberus',
    'vorkath',
    'wave 70',
    'colosseum 13',
    'verzik p1',
    'verzik reds',
    'yama p2',
    'phase 4',
    '168',
    // Words from two different contracts.
    'forfeit crush',
    'colosseum jad',
  ])('finds nothing for "%s"', (query) => {
    expect(find(query)).toEqual([]);
  });

  it('puts names before starts, and starts before descriptions', () => {
    expect(find('sol')[0]).toBe('sol_heredit: Wave 12');
    expect(find('blood')).toEqual(['verzik', 'xarpus', 'yama_p3: Bloodied Blows']);
    expect(find('full')).toEqual(['vardorvis: Full', 'duke', 'leviathan']);
    // One letter could still become any start.
    expect(find('v')).toEqual(['vardorvis', 'verzik', 'doom', 'yama_p3', 'duke', 'whisperer']);
  });

  it('drops a description matched by how a word begins once a name has every word in full', () => {
    expect(find('sol')).toEqual(['sol_heredit: Wave 12']);
    // Not a name in full: a word still being typed, or one no single fight has beside the other.
    expect(find('so')).toEqual(expect.arrayContaining(['sol_heredit: Wave 12', 'great_olm', 'bandos']));
    expect(find('mag')).toEqual(['inferno: Wave 35', 'zulrah']);
    expect(find('olm sol')).toEqual(['great_olm']);
    // Whole words of a description still answer, beside a name or alone.
    expect(find('solo')).toEqual(['great_olm', 'bandos', 'wardens']);
    expect(find('jad')).toEqual(['inferno: Wave 67', 'zulrah']);
  });

  it('forgives a slip in a name, never in a number, and only when nothing matches as typed', () => {
    expect(find('vardovis')).toEqual(['vardorvis']);
    expect(find('verzik wbes')).toEqual(['verzik: Webs']);
    expect(find('forfiet breath')).toEqual(['yama_p3: Forfeit Breath']);
    expect(find('infreno 63')).toEqual(['inferno: Wave 63']);
    expect(find('infreno 70')).toEqual([]);
  });

  it('returns whole cards, in the order given for an empty query', () => {
    for (const query of ['', '  ', '!'])
      expect(searchLobbyStarts(cards, query)).toEqual(cards.map((card) => ({ card })));
    expect(searchLobbyStarts(cards, 'forfeit')[0].card).toBe(cardOf('yama_p3'));
  });

  it('finds an unavailable contract as itself', () => {
    const card = fixture([contract('fixture', 'Plain'), contract('fixture_soon', 'Later', false)]);
    expect(searchLobbyStarts([card], 'later')).toEqual([
      { card, start: { kind: 'fixture_soon', label: 'Later', available: false } },
    ]);
  });
});
