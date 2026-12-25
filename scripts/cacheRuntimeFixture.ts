/**
 * Infrastructure for the runtime cache-coverage check (`scripts/cache-runtime.check.ts`).
 *
 * The check runs production loading code against the trimmed artifact that ships and records
 * every archive those loaders read. A trimmed-out archive is a zero-length entry, and loaders that
 * swallow the failure still made the read, so any recorded read that comes back empty or does not
 * decode is an asset the trim lost.
 *
 * The trim also blanks files inside archives it keeps: a config entry (index 2) or a texture
 * definition (9:0) becomes zero-length, its id still listed. Those reads succeed, and production
 * then uses a default type or draws the face untextured without complaint, so they are watched where
 * production asks for them: every type loader's config read, and every texture id mapped to a layer.
 *
 * It deliberately shares nothing with the trimmer's root collection (`scripts/cacheRoots.ts`,
 * `scripts/discoverCacheUsage.ts`, `scripts/trim-cache.ts`): it is an independent witness, so a
 * root the trimmer forgets cannot also be forgotten here.
 *
 * Everything in this module is environment-light so the synthetic self-tests in
 * `scripts/__tests__/cacheRuntimeFixture.test.ts` can exercise it without a cache.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { type CacheMeta, CacheStorage } from '../src/cache/CacheStorage';
import { type CacheInfo, type DownloadedCache, type KeysData, OpenRS2Client } from '../src/cache/OpenRS2Client';
import type { ApiType } from '../src/rs/cache/ApiType';
import { CacheSystem } from '../src/rs/cache/CacheSystem';
import { Container } from '../src/rs/cache/Container';
import type { CacheStore } from '../src/rs/cache/store/CacheStore';
import { Brotli } from '../src/rs/compression/Brotli';
import type { Type } from '../src/rs/config/Type';
import { ArchiveTypeLoader } from '../src/rs/config/TypeLoader';
import { ByteBuffer } from '../src/rs/io/ByteBuffer';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEFAULT_TRIMMED_DIR = path.join(REPO_ROOT, 'public', 'osrs-cache');

/** `<dir>/manifest.json`: the mirror manifest production reads as its `CacheInfo`. */
export function readTrimmedManifest(trimmedDir: string): CacheInfo {
  const manifestPath = path.join(trimmedDir, 'manifest.json');
  if (!existsSync(manifestPath)) throw new Error(`[cache-runtime] Missing trimmed manifest ${manifestPath}`);
  return JSON.parse(readFileSync(manifestPath, 'utf-8')) as CacheInfo;
}

export interface ObservedArchiveRead {
  readonly indexId: number;
  readonly archiveId: number;
  /** Set for a file inside the archive: a config entry, or a texture definition of 9:0. */
  readonly fileId?: number;
  /** Label of the scenario that first requested the archive or file. */
  readonly scenario: string;
  /** Source frames of the first request, innermost first. */
  readonly stack?: string;
}

export const archiveKey = (indexId: number, archiveId: number): string => `${indexId}:${archiveId}`;

/** Every {@link ArchiveTypeLoader} reads an archive of this index. */
export const CONFIG_INDEX = 2;
/** Archive 0 holds the texture definitions, one file per texture id. */
export const TEXTURE_INDEX = 9;

/**
 * Collects every archive read made through a {@link RecordingStore}, and every config entry and
 * texture requested, attributed to the scenario that was running when each was first requested. Reads
 * are cumulative across scenarios: loaders cache what they decode, so a later scenario reaching an
 * already-read archive adds nothing.
 */
export class ArchiveReadRecorder {
  currentScenario = 'cache bootstrap';
  /** Files requested that the runtime could not use. */
  readonly fileProblems: ArchiveProblem[] = [];
  private readonly reads = new Map<string, ObservedArchiveRead>();
  /** Files requested, as `archive:file`, per index. */
  private readonly files = new Map<number, Set<string>>();

  constructor(private readonly captureStacks = true) {}

  record(indexId: number, archiveId: number): void {
    const key = archiveKey(indexId, archiveId);
    if (this.reads.has(key)) return;
    this.reads.set(key, this.observe({ indexId, archiveId }));
  }

  /** Records a request for one file of an archive; `loss` says why the runtime cannot use it. */
  recordFile(indexId: number, archiveId: number, fileId: number, loss?: string): void {
    const key = `${archiveId}:${fileId}`;
    const files = this.files.get(indexId) ?? new Set();
    if (files.has(key)) return;
    this.files.set(indexId, files.add(key));
    if (loss) this.fileProblems.push({ read: this.observe({ indexId, archiveId, fileId }), reason: loss });
  }

  /** Distinct files of the index requested so far. */
  filesRequested(indexId: number): number {
    return this.files.get(indexId)?.size ?? 0;
  }

  private observe(target: Pick<ObservedArchiveRead, 'indexId' | 'archiveId' | 'fileId'>): ObservedArchiveRead {
    return {
      ...target,
      scenario: this.currentScenario,
      ...(this.captureStacks ? { stack: requestStack() } : {}),
    };
  }

  get size(): number {
    return this.reads.size;
  }

  has(indexId: number, archiveId: number): boolean {
    return this.reads.has(archiveKey(indexId, archiveId));
  }

  get(indexId: number, archiveId: number): ObservedArchiveRead | undefined {
    return this.reads.get(archiveKey(indexId, archiveId));
  }

  entries(): ObservedArchiveRead[] {
    return [...this.reads.values()].sort((a, b) => a.indexId - b.indexId || a.archiveId - b.archiveId);
  }
}

const STACK_FRAME_LIMIT = 6;

function requestStack(): string {
  const frames = (new Error().stack ?? '').split('\n').slice(1);
  const relevant = frames.filter(
    (frame) =>
      frame.includes('/src/') &&
      !frame.includes('/src/rs/cache/') &&
      !frame.includes('node_modules') &&
      !frame.includes('cacheRuntimeFixture'),
  );
  return relevant
    .slice(0, STACK_FRAME_LIMIT)
    .map((frame) => frame.trim().replace(/^at /, '').replace(`${REPO_ROOT}/`, ''))
    .join(' <- ');
}

/** Serves another store's reads, reporting each to a recorder. */
export class RecordingStore implements CacheStore<ApiType.SYNC> {
  constructor(
    private readonly source: CacheStore<ApiType.SYNC>,
    private readonly recorder: ArchiveReadRecorder,
  ) {}

  read(indexId: number, archiveId: number): Int8Array {
    this.recorder.record(indexId, archiveId);
    return this.source.read(indexId, archiveId);
  }
}

/** The real clock, taken before a fight installs fake timers. */
const realNow = performance.now.bind(performance);

/** The Brotli chunks decoded while tracing: what the store's limit on kept chunks costs in repeats. */
export interface ChunkDecodes {
  decodes: number;
  /** Where each decoded chunk starts in the pack. */
  readonly distinct: Set<number>;
  totalMs: number;
  slowestMs: number;
}

/**
 * Wraps every store the production cache stack opens while installed, so reads by the real
 * `CacheManager` are recorded without changing how it builds its `CacheSystem`. The returned
 * `sources` are the unwrapped stores the reads were served from. Also records each config entry a
 * type loader reads. An id the archive does not list never existed, so asking for it is no loss.
 * `chunks` counts the pack's chunk decodes.
 */
export function installArchiveReadTracing(recorder: ArchiveReadRecorder): {
  readonly sources: CacheStore<ApiType.SYNC>[];
  readonly chunks: ChunkDecodes;
  restore(): void;
} {
  const original = CacheSystem.fromStore.bind(CacheSystem);
  const sources: CacheStore<ApiType.SYNC>[] = [];
  const spy = vi.spyOn(CacheSystem, 'fromStore').mockImplementation((store, indexIds) => {
    sources.push(store);
    return original(new RecordingStore(store, recorder), indexIds);
  });
  const getDataBuffer = ArchiveTypeLoader.prototype.getDataBuffer;
  const configSpy = vi.spyOn(ArchiveTypeLoader.prototype, 'getDataBuffer').mockImplementation(function (
    this: ArchiveTypeLoader<Type>,
    id,
  ) {
    // Before production sees it: the loader throws on a blank entry, and its caller swallows that.
    const file = this.archive.getFile(id);
    if (file) {
      recorder.recordFile(CONFIG_INDEX, this.archive.id, id, file.data.length === 0 ? 'blank entry' : undefined);
    }
    return getDataBuffer.call(this, id);
  });
  const decompress = Brotli.decompress;
  const chunks: ChunkDecodes = { decodes: 0, distinct: new Set(), totalMs: 0, slowestMs: 0 };
  const chunkSpy = vi.spyOn(Brotli, 'decompress').mockImplementation((compressed, size) => {
    const started = realNow();
    const data = decompress(compressed, size);
    const ms = realNow() - started;
    chunks.decodes++;
    chunks.distinct.add(compressed.byteOffset);
    chunks.totalMs += ms;
    chunks.slowestMs = Math.max(chunks.slowestMs, ms);
    return data;
  });
  return {
    sources,
    chunks,
    restore: () => {
      chunkSpy.mockRestore();
      spy.mockRestore();
      configSpy.mockRestore();
    },
  };
}

/**
 * The texture-id-to-layer mapper the renderer gives its mesh builders, recording each id it is asked
 * for. A face or tile whose texture has no layer (-1, as `TextureArrayManager` answers) draws
 * untextured, so that is a loss.
 */
export function recordingTextureMapper(
  recorder: ArchiveReadRecorder,
  layers: ReadonlyMap<number, number>,
): (textureId: number) => number {
  // Asked per face and per terrain vertex, so a repeat costs one lookup.
  const recorded = new Set<number>();
  return (textureId) => {
    const layer = layers.get(textureId);
    if (!recorded.has(textureId)) {
      recorded.add(textureId);
      recorder.recordFile(TEXTURE_INDEX, 0, textureId, layer === undefined ? 'texture not loaded' : undefined);
    }
    return layer ?? -1;
  };
}

/** Serves one in-memory cache.pack in place of the network, as the mirror would. */
export class LocalCacheTransport extends OpenRS2Client {
  constructor(
    private readonly info: CacheInfo,
    private readonly pack: ArrayBuffer,
    private readonly keys: KeysData = [],
  ) {
    super('local-cache-transport');
  }

  override async getManifest(): Promise<CacheInfo> {
    return this.info;
  }

  override async downloadCache(
    id: number,
    onProgress?: (percent: number, receivedBytes: number) => void,
  ): Promise<DownloadedCache> {
    if (id !== this.info.id) throw new Error(`LocalCacheTransport only serves cache ${this.info.id}, not ${id}`);
    onProgress?.(100, this.pack.byteLength);
    return { data: this.pack, matchesManifest: true };
  }

  override async downloadKeys(): Promise<KeysData> {
    return this.keys;
  }
}

/** Browser storage held in memory, starting empty so the manager takes its download path. */
export class InMemoryCacheStorage extends CacheStorage {
  private readonly files = new Map<string, ArrayBuffer>();
  private readonly metas = new Map<number, CacheMeta>();
  private readonly parsed = new Map<string, unknown>();

  override async storeCacheFile(name: string, data: ArrayBuffer, cacheId = 0): Promise<void> {
    this.files.set(`${cacheId}/${name}`, data);
  }
  override async getCacheFile(name: string, cacheId = 0): Promise<ArrayBuffer | null> {
    return this.files.get(`${cacheId}/${name}`) ?? null;
  }
  override async deleteCacheFiles(prefix: string, cacheId: number): Promise<void> {
    for (const key of [...this.files.keys()]) if (key.startsWith(`${cacheId}/${prefix}`)) this.files.delete(key);
  }
  override async storeCacheMeta(meta: CacheMeta): Promise<void> {
    this.metas.set(meta.cacheId, meta);
  }
  override async getCacheMeta(cacheId: number): Promise<CacheMeta | null> {
    return this.metas.get(cacheId) ?? null;
  }
  override async storeParsed(cacheId: number, kind: string, id: number, data: unknown): Promise<void> {
    this.parsed.set(`${cacheId}/${kind}/${id}`, data);
  }
  override async getParsed(cacheId: number, kind: string, id: number): Promise<unknown> {
    return this.parsed.get(`${cacheId}/${kind}/${id}`);
  }
  override async deleteCache(cacheId: number): Promise<void> {
    for (const key of [...this.files.keys()]) if (key.startsWith(`${cacheId}/`)) this.files.delete(key);
    this.metas.delete(cacheId);
  }
  override async deleteCacheMeta(cacheId: number): Promise<void> {
    this.metas.delete(cacheId);
  }
  override async deleteOlderCaches(installedCacheId: number): Promise<void> {
    for (const key of [...this.files.keys()]) {
      if (Number(key.slice(0, key.indexOf('/'))) < installedCacheId) this.files.delete(key);
    }
    for (const id of [...this.metas.keys()]) if (id < installedCacheId) this.metas.delete(id);
  }
  override async close(): Promise<void> {}
}

export interface ArchiveProblem {
  readonly read: ObservedArchiveRead;
  readonly reason: string;
}

/** Why `store` cannot serve `indexId:archiveId` to production, or undefined when it can. */
function archiveProblem(store: CacheStore<ApiType.SYNC>, indexId: number, archiveId: number): string | undefined {
  let raw: Int8Array;
  try {
    raw = store.read(indexId, archiveId);
  } catch (error) {
    return `unreadable: ${error instanceof Error ? error.message : String(error)}`;
  }
  if (raw.length === 0) return 'missing (empty entry)';
  try {
    Container.decode(new ByteBuffer(raw));
  } catch (error) {
    return `undecodable: ${error instanceof Error ? error.message : String(error)}`;
  }
  return undefined;
}

/**
 * Every recorded read must come back from `store` non-empty and decoding as production decodes
 * it. Production code that catches a failed load does not hide the loss: this re-reads what was
 * recorded rather than trusting whether the workload threw.
 */
export function findArchiveProblems(
  reads: Iterable<ObservedArchiveRead>,
  store: CacheStore<ApiType.SYNC>,
): ArchiveProblem[] {
  const problems: ArchiveProblem[] = [];
  for (const read of reads) {
    const reason = archiveProblem(store, read.indexId, read.archiveId);
    if (reason) problems.push({ read, reason });
  }
  return problems;
}

export function formatArchiveProblems(problems: readonly ArchiveProblem[], limit = 200): string {
  const lines = problems.slice(0, limit).map(({ read, reason }) => {
    const at = read.stack ? `\n      first requested from ${read.stack}` : '';
    const file = read.fileId === undefined ? '' : `:${read.fileId}`;
    return `  [${read.scenario}] ${archiveKey(read.indexId, read.archiveId)}${file} ${reason}${at}`;
  });
  if (problems.length > limit) lines.push(`  ... and ${problems.length - limit} more`);
  return lines.join('\n');
}

export class ScenarioNotExercisedError extends Error {}

export interface ScenarioContext {
  /** Records that the scenario's intended action or branch really ran. */
  confirm(evidence: string): void;
  /** Fails the scenario unless `condition` holds, recording `evidence` when it does. */
  require(condition: unknown, evidence: string): void;
}

export interface ScenarioResult {
  readonly label: string;
  readonly family: string;
  readonly evidence: readonly string[];
  readonly newArchiveReads: number;
  readonly durationMs: number;
}

/**
 * Runs labeled workload scenarios, attributing archive reads to each. Loaders log and swallow
 * their own failures, so returning without throwing proves nothing: a scenario must confirm the
 * action it exists to exercise, and one that confirms nothing fails.
 */
export class ScenarioRunner {
  readonly results: ScenarioResult[] = [];

  constructor(private readonly recorder: ArchiveReadRecorder) {}

  async run(family: string, label: string, body: (context: ScenarioContext) => unknown): Promise<ScenarioResult> {
    if (this.results.some((result) => result.label === label)) throw new Error(`duplicate scenario label ${label}`);
    const evidence: string[] = [];
    const context: ScenarioContext = {
      confirm: (what) => {
        evidence.push(what);
      },
      require: (condition, what) => {
        if (!condition) throw new ScenarioNotExercisedError(`[${label}] expected: ${what}`);
        evidence.push(what);
      },
    };
    const previous = this.recorder.currentScenario;
    const readsBefore = this.recorder.size;
    const started = Date.now();
    this.recorder.currentScenario = label;
    try {
      await body(context);
    } finally {
      this.recorder.currentScenario = previous;
    }
    if (evidence.length === 0) {
      throw new ScenarioNotExercisedError(`[${label}] completed without confirming its action ran`);
    }
    const result: ScenarioResult = {
      label,
      family,
      evidence,
      newArchiveReads: this.recorder.size - readsBefore,
      durationMs: Date.now() - started,
    };
    this.results.push(result);
    return result;
  }

  ran(label: string): boolean {
    return this.results.some((result) => result.label === label);
  }
}

/**
 * Encounter-specific dynamic-asset coverage: the scenarios that exercise each encounter kind's own
 * runtime assets. A kind with no entry, or a listed scenario that did not run, fails the check.
 */
export function findUncoveredEncounterKinds(
  kinds: readonly string[],
  coverage: Readonly<Record<string, readonly string[]>>,
  ran: (label: string) => boolean,
): string[] {
  const uncovered: string[] = [];
  for (const kind of kinds) {
    const scenarios = coverage[kind] ?? [];
    if (scenarios.length === 0) uncovered.push(`${kind}: no workload coverage declared`);
    for (const label of scenarios) if (!ran(label)) uncovered.push(`${kind}: scenario "${label}" did not run`);
  }
  return uncovered;
}
