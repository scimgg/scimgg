/**
 * The exact starts Explore offers for a fight, and the search that finds them. The choices are each
 * encounter's own setup control (`encounterControlsForKind`) or its contracts, so a start added
 * there is offered here without a second list. Nothing in this file saves.
 */
import { DUKE_KIND, LEVIATHAN_KIND, VARDORVIS_KIND, WARDENS_KIND, WHISPERER_KIND } from '../encounters/catalog';
import { DOOM_START_PHASE_KEY } from '../encounters/doom/controls';
import { OLM_START_PHASE_KEY } from '../encounters/greatOlm/controls';
import { FIRST_INFERNO_WAVE, ZUK_WAVE } from '../encounters/inferno/constants';
import { INFERNO_START_WAVE_KEY, resolveInfernoRunSetup } from '../encounters/inferno/controls';
import { WAVE_JUMPS, waveCompositionText } from '../encounters/inferno/waveInfo';
import { LEVIATHAN_START_PHASE_KEY } from '../encounters/leviathan/controls';
import { encounterControlsForKind, encounterOpeningLabel, resolveEncounterEntry } from '../encounters/modules';
import { COLOSSEUM_START_WAVE_KEY, resolveColosseumStartWave } from '../encounters/solHeredit/controls';
import { VERZIK_START_KEY } from '../encounters/verzik/VerzikEncounter';
import { WARDENS_START_KEY, wardensOpeningLabel } from '../encounters/wardens/controls';
import { WHISPERER_START_PHASE_KEY } from '../encounters/whisperer/controls';
import { XARPUS_START_KEY } from '../encounters/xarpus/controls';
import { ZULRAH_ROTATION_KEY } from '../encounters/zulrah/controls';
import { allowedEdits, damerauLevenshtein, normalizeText, stem } from '../settingsSearch/match';
import { DUKE_START_PHASE_KEY } from '../types/duke';
import type { MechanicsConfig } from '../types/simulation';
import { VARDORVIS_START_PHASE_KEY } from '../types/vardorvis';
import { type BossCard, encounterEntries } from './EncounterPicker';
import { encounterSummary, ownsKind } from './lobbyEncounters';

export interface LobbyStart {
  /** The exact kind to enter: a contract's own, else the encounter's. */
  kind: string;
  /** Unique among its fight's choices. */
  label: string;
  /** What players know a numbered start by, in full: "Hard wave", "3 Jads", "Sol Heredit". */
  landmark?: string;
  /** What the start holds, "1 bat, 3 nibblers", unless `landmark` already says all of it. */
  detail?: string;
  /** Only the start's own setting, to save over the player's setup. Absent when the kind says it all. */
  mechanics?: Partial<MechanicsConfig>;
  available: boolean;
}

export interface LobbyStarts {
  type: 'phase' | 'wave' | 'contract' | 'single' | 'rotation';
  choices: readonly LobbyStart[];
  /** One of `choices`: the asked-for or saved start, else the first that can be played. */
  current: LobbyStart;
}

interface StartSetting {
  readonly type: 'phase' | 'wave' | 'rotation';
  readonly key: string;
  /** How the encounter reads a saved start, where its route query does not carry one to say so. */
  readonly read?: (saved: Readonly<Partial<MechanicsConfig>>) => string;
  /** The encounter's own name for a start, where its control's label is only a number. */
  readonly label?: (value: MechanicsConfig[string]) => string;
  /** What the encounter says about each start beyond its choice's label, by value. */
  readonly notes?: ReadonlyMap<string, StartNotes>;
  /** The full name of a start whose label is cut short, by value. For search only; never shown. */
  readonly fullNames?: Readonly<Record<string, string>>;
}

type StartNotes = Pick<LobbyStart, 'landmark' | 'detail'>;

/** The wave picker's own jumps and compositions. Fixed, so read once and not on every search. */
const INFERNO_WAVE_NOTES: ReadonlyMap<string, StartNotes> = new Map(
  Array.from({ length: ZUK_WAVE - FIRST_INFERNO_WAVE + 1 }, (_, i) => {
    const wave = FIRST_INFERNO_WAVE + i;
    const landmark = WAVE_JUMPS.find((jump) => jump.wave === wave)?.label;
    const detail = waveCompositionText(wave);
    // Jad, 3 Jads and TzKal-Zuk are their whole waves.
    const repeats = landmark !== undefined && detail.endsWith(landmark);
    return [String(wave), { ...(landmark && { landmark }), ...(!repeats && { detail }) }];
  }),
);

/** Which of an encounter's setup choices is where it starts; the rest (Olm's wall, say) stay in Configure. */
const START_SETTINGS: Readonly<Record<string, StartSetting>> = {
  [DUKE_KIND]: { type: 'phase', key: DUKE_START_PHASE_KEY },
  [LEVIATHAN_KIND]: { type: 'phase', key: LEVIATHAN_START_PHASE_KEY },
  [VARDORVIS_KIND]: { type: 'phase', key: VARDORVIS_START_PHASE_KEY },
  [WHISPERER_KIND]: {
    type: 'phase',
    key: WHISPERER_START_PHASE_KEY,
    fullNames: { souls: 'Soul Siphon', seeds: 'Corrupted Seeds' },
  },
  doom: { type: 'phase', key: DOOM_START_PHASE_KEY },
  great_olm: { type: 'phase', key: OLM_START_PHASE_KEY },
  verzik: { type: 'phase', key: VERZIK_START_KEY },
  xarpus: { type: 'phase', key: XARPUS_START_KEY },
  inferno: {
    type: 'wave',
    key: INFERNO_START_WAVE_KEY,
    read: (saved) => String(resolveInfernoRunSetup(saved).startWave),
    notes: INFERNO_WAVE_NOTES,
  },
  sol_heredit: {
    type: 'wave',
    key: COLOSSEUM_START_WAVE_KEY,
    read: (saved) => String(resolveColosseumStartWave(saved)),
  },
  // Its starting phase stays in Configure: a quick start carries one setting, and Zulrah's is its rotation.
  zulrah: { type: 'rotation', key: ZULRAH_ROTATION_KEY },
  [WARDENS_KIND]: {
    type: 'phase',
    key: WARDENS_START_KEY,
    label: (value) => wardensOpeningLabel({ [WARDENS_START_KEY]: String(value) }),
  },
};

/** The start setting of `kind` with its controls' own choices; undefined for a fight with one start. */
function startSetting(kind: string) {
  const setting = START_SETTINGS[kind];
  const controls = encounterControlsForKind(kind);
  const choices = controls?.mechanicsToggles.find(({ key }) => key === setting?.key)?.choices;
  return setting && controls && choices ? { ...setting, controls, choices } : undefined;
}

function startLabel(type: StartSetting['type'], value: string, label: string): string {
  if (type === 'wave') return `Wave ${value}`;
  return type === 'rotation' && /^\d+$/.test(value) ? `Rotation ${label}` : label;
}

/** The name a choice gives its number: "12 · Sol Heredit" is Sol Heredit. */
function choiceNotes(label: string): StartNotes {
  const landmark = label.split('·')[1]?.trim();
  return landmark ? { landmark } : {};
}

/**
 * The start a run of `saved` takes. A route query that carries the start is the encounter's own reading
 * of it, so writing and reading it back leaves a start the player could have picked, or a custom one it
 * supports; whatever else is stored runs as the default. One that carries only other settings (Olm's
 * raid scale) says nothing about the start, and the saved value is read as it is.
 */
function savedStart(
  { key, read, controls, choices }: NonNullable<ReturnType<typeof startSetting>>,
  saved: Readonly<Partial<MechanicsConfig>>,
): { value: MechanicsConfig[string]; custom: boolean } {
  const { routeQuery, defaultMechanicsConfig } = controls;
  const throughAddress = (mechanics: Readonly<Partial<MechanicsConfig>>) =>
    routeQuery?.read(new URLSearchParams(routeQuery.write(mechanics)))?.[key];
  const carried = !read && choices.some((choice) => throughAddress({ [key]: choice.value }) === choice.value);
  const value = read ? read(saved) : carried ? throughAddress(saved) : saved[key];
  if (choices.some((choice) => choice.value === value)) return { value, custom: false };
  const custom = carried && value !== undefined;
  return { value: custom ? value : defaultMechanicsConfig[key], custom };
}

/**
 * Where `card`'s fight can start. `saved` is the player's setup for it. `preferredKind` asks for one
 * exact kind over that: a contract, or a retired kind such as `zuk`, which is the Inferno's wave 69.
 * A contract that cannot be played yet is returned as asked and unavailable, never swapped for another.
 */
export function lobbyStarts(card: BossCard, saved: Partial<MechanicsConfig> = {}, preferredKind?: string): LobbyStarts {
  const entry = preferredKind === undefined ? undefined : resolveEncounterEntry(preferredKind);
  const wanted = entry?.kind ?? preferredKind;
  const owned = wanted !== undefined && ownsKind(card, wanted);

  const setting = startSetting(card.kind);
  if (setting) {
    const { type, key, notes } = setting;
    const choices: LobbyStart[] = setting.choices.map(({ value, label }) => ({
      kind: card.kind,
      label: setting.label?.(value) ?? startLabel(type, value, label),
      ...(notes?.get(String(value)) ?? choiceNotes(label)),
      mechanics: { [key]: value },
      available: true,
    }));
    const { value, custom } = savedStart(setting, owned ? { ...saved, ...entry?.mechanics } : saved);
    // Vardorvis alone has a custom start: a percent of his health.
    if (custom) choices.push({ kind: card.kind, label: `${value} HP`, mechanics: { [key]: value }, available: true });
    return { type, choices, current: choices.find(({ mechanics }) => mechanics?.[key] === value) ?? choices[0] };
  }

  const entries = encounterEntries(card);
  const single = entries.length === 1;
  const choices = entries.map(
    ({ encounterKind, name, available }): LobbyStart => ({
      kind: encounterKind,
      label: single ? 'Fight' : name,
      available,
    }),
  );
  return {
    type: single ? 'single' : 'contract',
    choices,
    current:
      (owned ? choices.find(({ kind }) => kind === wanted) : undefined) ??
      choices.find(({ available }) => available) ??
      choices[0],
  };
}

/** A word with its stem, worked out once and not for every pair compared. */
interface Word {
  readonly raw: string;
  /** A word with a number in it is its own stem: it only ever matches whole. */
  readonly stem: string;
  readonly numbered: boolean;
}

function toWord(raw: string): Word {
  const numbered = /\d/.test(raw);
  return { raw, stem: numbered ? raw : stem(raw), numbered };
}

const FILLER = new Set(['the', 'of', 'at', 'and']);
/** Words that say what sort of start is meant, not which: "wave" alone names none of them. */
const START_TYPES = new Set(['phase', 'wave', 'contract', 'rotation']);

/** The words of `text`. "Phase 3" and "P3" are one word, so its number cannot match anything else. */
function terms(text: string): Word[] {
  const words = normalizeText(text)
    .replace(/\b(?:phase|p) ?(\d+)\b/g, 'p$1')
    .replace(/\bw(?:ave)?(\d+)\b/g, 'wave $1')
    .split(' ')
    .filter(Boolean);
  const kept = words.filter((word) => !FILLER.has(word));
  return (kept.length ? kept : words).map(toWord);
}

/** What a search may match in `texts`: their words, and neighbors joined, so "zulandra" finds Zul-Andra. */
function wordsOf(...texts: readonly (string | false | null | undefined)[]): Word[] {
  const found = texts.flatMap((text) => {
    const words = normalizeText(text || '')
      .split(' ')
      .filter(Boolean);
    const joined = words.slice(1).flatMap((word, i) => {
      // "Waves 1–68" is not wave 168.
      return /\d/.test(words[i]) && /\d/.test(word) ? [] : [words[i] + word];
    });
    return [...words, ...joined, ...terms(text || '').map(({ raw }) => raw)];
  });
  return [...new Set(found)].map(toWord);
}

type Matcher = (term: Word, word: Word) => boolean;

/** The whole word, give or take its ending: "raid" is Raids, "sol" is not Solo. */
const complete: Matcher = (term, word) => term.stem === word.stem;

/** As typed, or still being typed. A number has to be whole: 6 is not the start of 63. */
const typed: Matcher = (term, word) => complete(term, word) || (!term.numbered && word.raw.startsWith(term.raw));

/** A slip in a name, typed in full or still being typed. The first letter has to be right. */
const resembles: Matcher = (term, word) => {
  if (typed(term, word)) return true;
  const { raw, numbered } = term;
  const edits = allowedEdits(raw.length);
  if (!edits || numbered || word.raw[0] !== raw[0]) return false;
  return (
    damerauLevenshtein(raw, word.raw, edits) <= edits ||
    (raw.length >= 5 && damerauLevenshtein(raw, word.raw.slice(0, raw.length), edits) <= edits)
  );
};

/** Other words for a landmark's count: "Triple Jads" is 3 Jads. */
const COUNT_WORDS: Readonly<Record<string, readonly string[]>> = { 3: ['three', 'triple'] };

/** What a player may call each start: its label, its full name, its landmark, and its opening's name. */
function namedStarts(card: BossCard) {
  const { type, choices } = lobbyStarts(card);
  if (type === 'single') return [];
  const setting = startSetting(card.kind);
  const entries = setting ? [] : encounterEntries(card);
  return choices.map((start, i) => {
    const names = [start.label, start.label.replace(/^P(\d)$/, 'Phase $1')];
    if (entries.length && !terms(start.label).some(({ raw }) => raw === 'contract'))
      names.push(`Contract of ${start.label}`);
    const opening = start.mechanics && encounterOpeningLabel(start.kind, { mechanics: start.mechanics });
    if (opening) names.push(opening);
    const fullName = setting?.fullNames?.[String(start.mechanics?.[setting.key])];
    if (fullName) names.push(fullName);
    const { landmark } = start;
    const [, count, counted] = landmark?.match(/^(\d+) (.+)$/) ?? [];
    const counts = count ? [count, ...(COUNT_WORDS[count] ?? [])] : [];
    const words = wordsOf(...names, counted ?? landmark);
    if (landmark) names.push(landmark, ...counts.slice(1).map((word) => `${word} ${counted}`));
    return {
      start,
      names: names.map(terms),
      words,
      // Kept out of `words`: "3" is wave 3, and means the 3 Jads only beside "Jads".
      counts: counts.map(toWord),
      counted: wordsOf(counted),
      context: wordsOf(entries[i]?.subtitle),
    };
  });
}

const unique = (words: readonly Word[]) => [...new Map(words.map((word) => [word.raw, word])).values()];

/** Every word a search can match `card` by. */
function searchable(card: BossCard) {
  const { title, description, section, isWorkInProgress, tutorialKind, presentation } = card;
  const starts = namedStarts(card);
  const names = wordsOf(title, presentation.tagline);
  const text = wordsOf(
    section,
    presentation.setupContext,
    encounterSummary(card),
    presentation.blurb ?? description,
    presentation.entryName,
    isWorkInProgress && 'Beta',
    tutorialKind && 'Learn Lessons',
  );
  return {
    title: wordsOf(title),
    titleTerms: terms(title),
    names,
    text,
    starts,
    /** The names of the fight and of all its starts. */
    called: unique([...names, ...starts.flatMap(({ words }) => words)]),
    /** What describes the fight and its contracts. */
    prose: unique([...text, ...starts.flatMap(({ context }) => context)]),
  };
}

/** Nothing here depends on the player's setup, so each card is read once and not on every keystroke. */
const searchableCache = new WeakMap<BossCard, ReturnType<typeof searchable>>();

function cachedSearchable(card: BossCard) {
  let words = searchableCache.get(card);
  if (!words) {
    words = searchable(card);
    searchableCache.set(card, words);
  }
  return words;
}

/** Best first. A start's own name in full ranks with a fight's; "Sol" in a tagline comes after a title. */
const RANK = { exact: 0, title: 1, name: 2, start: 3, text: 4 } as const;

/** Whether a word says which start is meant. A letter could still become any of them. */
const isTelling = ({ raw, stem, numbered }: Word) =>
  (raw.length > 1 || numbered) && !START_TYPES.has(raw) && !START_TYPES.has(stem);

/** Whether `query` is `name` in full. "Head phase" is Head. */
const spells = (query: readonly Word[], name: readonly Word[]) => {
  const asked = query.filter(isTelling);
  const words = name.filter(isTelling);
  return (
    !!words.length && words.length === asked.length && words.every((word) => asked.some(({ raw }) => raw === word.raw))
  );
};

/** How well a start answers: words of the query it accounts for, those typed as it has them, words left over. */
interface Closeness {
  readonly own: number;
  readonly verbatim: number;
  readonly spare: number;
}
const closer = (a: Closeness, b: Closeness) => b.own - a.own || b.verbatim - a.verbatim || a.spare - b.spare;

function matchCard(card: BossCard, query: readonly Word[], matches: Matcher) {
  const { title, titleTerms, names, text, starts, called, prose } = cachedSearchable(card);
  const has = (words: readonly Word[], matcher = matches) => {
    return (term: Word) => words.some((word) => matcher(term, word));
  };
  // Typos are forgiven in names only.
  const inCard = (term: Word) => has(names)(term) || has(text, typed)(term);

  // A name typed in full, as against a description found only by how one of its words begins.
  const inFull = query.some(isTelling) && query.every(({ raw }) => called.some((word) => word.raw === raw));
  const named = starts
    .flatMap(({ start, names: startNames, words, counts, counted, context }) => {
      const counting = counts.length > 0 && query.some(has(counted));
      const own = query.filter((term) => has(words)(term) || (counting && has(counts)(term)));
      if (!own.some(isTelling)) return [];
      if (!query.every((term) => own.includes(term) || inCard(term) || has(context, typed)(term))) return [];
      const spare = Math.min(
        ...startNames.map((name) => name.filter((word) => !query.some((term) => matches(term, word))).length),
      );
      // "Jad" and "Jads" are different waves, though either word finds both.
      const verbatim = own.filter(({ raw }) => words.some((word) => word.raw === raw)).length;
      return [{ start, own: own.length, verbatim, spare, exact: startNames.some((name) => spells(query, name)) }];
    })
    .sort(closer);
  const [best, next] = named;
  // Two starts answering equally well name neither: the fight is the result.
  const match = best && !(next && closer(best, next) === 0) ? best : undefined;

  if (match?.exact) return { rank: RANK.exact, start: match.start, inFull };
  if (spells(query, titleTerms)) return { rank: RANK.exact, inFull };
  const rank = query.every(has(title)) ? RANK.title : query.every(has(names)) ? RANK.name : undefined;
  if (match) return { rank: rank ?? RANK.start, start: match.start, inFull };
  if (rank !== undefined) return { rank, inFull };
  // One contract has to account for the whole description, not several between them.
  const described = [[], ...starts.map(({ words, context }) => [...words, ...context])].some((own) =>
    query.every((term) => inCard(term) || has(own, typed)(term)),
  );
  if (!described && !named.length) return undefined;
  const incidental = query.some((term) => !has(called)(term) && !has(prose, complete)(term));
  return { rank: RANK.text, inFull, incidental };
}

/**
 * The cards matching every word of `query`, best first, else in the order given. A result carries a
 * `start` only when the query names that one start ("webs", "inferno 63", "hard wave", "forfeit breath");
 * a fight's name, a description or a word several starts share finds the fight alone. Once a fight or
 * start has every word in its name, a description no longer matches by how a word begins: "sol" is
 * Sol Heredit, not every solo fight. Typos count only when nothing matches as typed.
 */
export function searchLobbyStarts(
  cards: readonly BossCard[],
  query: string,
): readonly { card: BossCard; start?: LobbyStart }[] {
  const asked = terms(query);
  if (!asked.length) return cards.map((card) => ({ card }));
  const find = (matches: Matcher) => {
    const found = cards.flatMap((card) => {
      const match = matchCard(card, asked, matches);
      return match ? [{ card, ...match }] : [];
    });
    const isName = found.some(({ inFull }) => inFull);
    return found
      .filter(({ incidental }) => !(isName && incidental))
      .sort((a, b) => a.rank - b.rank)
      .map(({ card, start }) => (start ? { card, start } : { card }));
  };
  const results = find(typed);
  return results.length ? results : find(resembles);
}
