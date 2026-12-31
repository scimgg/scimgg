/**
 * Solo drill progress, per Tech: facts only, with no target or mastery. Stored apart from tutorial
 * step progress (`src/tutorial/persistence.ts`) and written once per judged unit: a closed cycle in
 * open-ended practice (`practicesOpenEnded`), else a whole attempt's terminal verdict. Counts and the
 * latest result only: no run of passes is kept.
 *
 * Every entry is tied to the goal version it was earned under. An entry saved under another version
 * reads as absent and is replaced by the next write, so a materially changed task starts from zero.
 *
 * Beside the entries the store keeps one practice path: the main path (an introductory walkthrough or
 * a method) the learner last deliberately started Guided or a Drill on. Only `recordPracticeStart`
 * writes it; watching, verdicts and resetting one Tech leave it as it is.
 *
 * Both additions are optional fields of the same version-1 store, so a store written before them
 * loads unchanged, and one written after them still loads in a build without them.
 *
 * Reads are synchronous and cheap, like tutorial progress: React consumers read during render, and a
 * component that writes or resets re-renders itself afterward.
 */
import { deleteSetting, loadSetting, saveSetting } from '../util/storage';

export const TRAINING_PROGRESS_KEY = 'osrs-training-progress';

/** Bumped when the stored shape changes; a store in any other format reads as empty. */
const STORE_VERSION = 1;

/** The latest judged unit's result: clean, or a miss with its short reason when the verdict gave one. */
export interface TechResult {
  readonly outcome: 'clean' | 'miss';
  readonly reason?: string;
}

export interface TechProgress {
  /** The Tech goal version these counts were earned under. */
  readonly goalVersion: number;
  /** Judged units recorded. */
  readonly attempts: number;
  /** Of those, the clean passes. */
  readonly successes: number;
  /** The latest recorded unit's result. Absent on an entry stored before results were kept. */
  readonly lastResult?: TechResult;
}

export interface SoloVerdict {
  readonly techId: string;
  readonly goalVersion: number;
  readonly passed: boolean;
  /** A miss's short reason, kept as the entry's `lastResult.reason`; ignored on a pass. */
  readonly reason?: string;
}

/**
 * A main practice path: `courseId` is the course (`TrainingFight.id`, the base encounter kind) and
 * `rootTechId` the path's first step when it was chosen (`practicePathOf`).
 */
export interface PracticePathRef {
  readonly courseId: string;
  readonly rootTechId: string;
}

interface StoredProgress {
  version: number;
  techs: Record<string, TechProgress>;
  path?: PracticePathRef;
}

interface Store {
  readonly entries: Map<string, TechProgress>;
  path: PracticePathRef | null;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isName(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** A stored result that agrees with its counts, or null: a malformed result is read past, not its counts. */
function parseResult(value: unknown, { attempts, successes }: TechProgress): TechResult | null {
  if (typeof value !== 'object' || value === null) return null;
  const { outcome, reason } = value as Record<string, unknown>;
  if (outcome === 'clean') return successes > 0 ? { outcome } : null;
  if (outcome !== 'miss' || successes >= attempts) return null;
  return isName(reason) ? { outcome, reason } : { outcome };
}

/** A stored entry's counts and result. A field an older build stored (a best streak) is read past and not kept. */
function parseEntry(value: unknown): TechProgress | null {
  if (typeof value !== 'object' || value === null) return null;
  const { goalVersion, attempts, successes, lastResult } = value as Record<string, unknown>;
  if (!isCount(goalVersion) || !isCount(attempts) || !isCount(successes)) return null;
  if (successes > attempts) return null;
  const counts = { goalVersion, attempts, successes };
  const result = parseResult(lastResult, counts);
  return result ? { ...counts, lastResult: result } : counts;
}

function parsePath(value: unknown): PracticePathRef | null {
  if (typeof value !== 'object' || value === null) return null;
  const { courseId, rootTechId } = value as Record<string, unknown>;
  return isName(courseId) && isName(rootTechId) ? { courseId, rootTechId } : null;
}

/**
 * The valid stored entries, whatever their goal version, and the practice path. Anything foreign or
 * malformed is dropped.
 */
function loadStore(): Store {
  const store: Store = { entries: new Map(), path: null };
  const stored = loadSetting<unknown>(TRAINING_PROGRESS_KEY);
  if (typeof stored !== 'object' || stored === null) return store;
  const { version, techs, path } = stored as Record<string, unknown>;
  if (version !== STORE_VERSION || typeof techs !== 'object' || techs === null || Array.isArray(techs)) {
    return store;
  }
  for (const [techId, value] of Object.entries(techs)) {
    const entry = parseEntry(value);
    if (entry) store.entries.set(techId, entry);
  }
  store.path = parsePath(path);
  return store;
}

function saveStore({ entries, path }: Store): void {
  const stored: StoredProgress = {
    version: STORE_VERSION,
    techs: Object.fromEntries(entries),
    ...(path ? { path } : {}),
  };
  saveSetting(TRAINING_PROGRESS_KEY, stored);
}

function assertCount(name: string, value: number): void {
  if (!isCount(value)) throw new RangeError(`${name} must be a non-negative integer, got ${value}`);
}

/** The Tech's progress under `goalVersion`, or null if none was recorded under that version. */
export function loadTechProgress(techId: string, goalVersion: number): TechProgress | null {
  const entry = loadStore().entries.get(techId);
  return entry?.goalVersion === goalVersion ? entry : null;
}

/**
 * Progress for each Tech in `goalVersions` (Tech id to its current goal version) that has some under
 * that version. Stored entries for other versions or other Techs are left out.
 */
export function loadAllTechProgress(goalVersions: ReadonlyMap<string, number>): Map<string, TechProgress> {
  const current = new Map<string, TechProgress>();
  for (const [techId, entry] of loadStore().entries) {
    if (goalVersions.get(techId) === entry.goalVersion) current.set(techId, entry);
  }
  return current;
}

/**
 * Whether any lesson has a recorded attempt, under whatever goal version: the learner has practiced
 * here before. Reading stored counts only; nothing is written.
 */
export function hasRecordedAttempt(): boolean {
  for (const entry of loadStore().entries.values()) if (entry.attempts > 0) return true;
  return false;
}

/** Records one judged unit's verdict, as the Tech's latest result too, and returns its progress after it. */
export function recordSoloVerdict({ techId, goalVersion, passed, reason }: SoloVerdict): TechProgress {
  assertCount('goalVersion', goalVersion);
  const store = loadStore();
  const previous = store.entries.get(techId);
  const base = previous?.goalVersion === goalVersion ? previous : null;
  const next: TechProgress = {
    goalVersion,
    attempts: (base?.attempts ?? 0) + 1,
    successes: (base?.successes ?? 0) + (passed ? 1 : 0),
    lastResult: passed ? { outcome: 'clean' } : { outcome: 'miss', ...(isName(reason) ? { reason } : {}) },
  };
  store.entries.set(techId, next);
  saveStore(store);
  return next;
}

/**
 * Makes `path` the learner's practice path: called on a successful deliberate Guided or Drill launch
 * of a step on it. Records no attempt. Nothing else writes the path, so watching, browsing and practicing
 * a lesson on no path never replace it.
 */
export function recordPracticeStart(path: PracticePathRef): void {
  if (!isName(path.courseId) || !isName(path.rootTechId)) {
    throw new TypeError(`a practice path needs a course and a root lesson, got ${JSON.stringify(path)}`);
  }
  const store = loadStore();
  if (store.path?.courseId === path.courseId && store.path.rootTechId === path.rootTechId) return;
  store.path = { courseId: path.courseId, rootTechId: path.rootTechId };
  saveStore(store);
}

/** The practice path last recorded, or null. Whether it still names a path is the course index's to say. */
export function loadPracticePath(): PracticePathRef | null {
  return loadStore().path;
}

/** Forgets one Tech's counts and latest result. The practice path, a course's, is kept. */
export function resetTechProgress(techId: string): void {
  const store = loadStore();
  if (!store.entries.delete(techId)) return;
  saveStore(store);
}

/** Forgets every Tech's progress and the practice path. */
export function resetAllTechProgress(): void {
  deleteSetting(TRAINING_PROGRESS_KEY);
}
