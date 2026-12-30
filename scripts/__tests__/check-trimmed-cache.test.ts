import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Archive } from '../../src/rs/cache/Archive';
import { ArchiveFile } from '../../src/rs/cache/ArchiveFile';
import { CacheIndexDat2 } from '../../src/rs/cache/CacheIndex';
import { CacheSystem } from '../../src/rs/cache/CacheSystem';
import { ReferenceTable } from '../../src/rs/cache/ref/ReferenceTable';
import { MemoryStore } from '../../src/rs/cache/store/MemoryStore';
import { PackedCacheStore } from '../../src/rs/cache/store/PackedCacheStore';
import { Brotli } from '../../src/rs/compression/Brotli';
import { ByteBuffer } from '../../src/rs/io/ByteBuffer';
import { StringUtil } from '../../src/rs/util/StringUtil';
import { type CacheRoots, collectCacheRoots } from '../cacheRoots';
import { ArtifactChecker, checkArtifact, checkRoots, readArtifact } from '../check-trimmed-cache';
import { computeTraceSpecHash, discoverCacheUsage } from '../discoverCacheUsage';
import { type PackIndex, packIndices } from '../packCache';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LOCAL_MIRROR = path.join(REPO_ROOT, 'public', 'osrs-cache');
const hasLocalMirror = existsSync(path.join(LOCAL_MIRROR, 'cache.pack'));

beforeAll(() => Brotli.init());

let tempDir: string | undefined;
afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = undefined;
});

/**
 * Model index 7 whose reference table lists archives 0 and 1. Archive 0 is stored; archive 1 has
 * the zeroed idx entry the trim leaves for an archive it dropped.
 */
function trimmedModelIndex(): { cache: CacheSystem; store: MemoryStore } {
  const payload = Buffer.from([1, 2, 3]);
  const container = Buffer.alloc(5 + payload.length);
  container.writeInt32BE(payload.length, 1);
  payload.copy(container, 5);

  const dataFile = new ArrayBuffer(528 + container.length);
  new DataView(dataFile).setUint8(527, 7);
  new Uint8Array(dataFile, 528).set(container);
  const indexFile = new ArrayBuffer(12);
  const entry = new DataView(indexFile);
  entry.setUint16(1, container.length);
  entry.setUint8(5, 1);
  const indexFiles: (ArrayBuffer | undefined)[] = [];
  indexFiles[7] = indexFile;
  const store = new MemoryStore(dataFile, indexFiles, new ArrayBuffer(0));

  const table = Buffer.alloc(32);
  table[0] = 5;
  table.writeUInt16BE(2, 2);
  table.writeUInt16BE(1, 6);
  table.writeUInt16BE(1, 24);
  table.writeUInt16BE(1, 26);
  const indices: (CacheIndexDat2 | undefined)[] = [];
  indices[7] = new CacheIndexDat2(7, ReferenceTable.decode(new ByteBuffer(Int8Array.from(table))), store);
  return { cache: new CacheSystem(indices), store };
}

function onlySpotAnim(id: number, label: string): CacheRoots {
  return { ...noRoots(), spotAnims: new Map([[id, label]]) };
}

function noRoots(): CacheRoots {
  return {
    spotAnims: new Map(),
    seqs: new Map(),
    npcs: new Map(),
    models: new Map(),
    wornItems: new Map(),
    wornGenders: new Map(),
    droppedItems: new Map(),
    identKits: new Map(),
    locs: new Map(),
    enums: new Map(),
    sprites: new Map(),
    soundEffects: new Map(),
    mapSquares: new Map(),
    drawnMapSquares: new Map(),
  };
}

describe('ArtifactChecker', () => {
  it('passes a stored archive', () => {
    const { cache, store } = trimmedModelIndex();
    const checker = new ArtifactChecker(cache, store);

    expect(checker.archive(7, 0, 'root -> model 0')?.getFile(0)?.data).toEqual(Int8Array.from([1, 2, 3]));
    expect(checker.missing).toEqual([]);
  });

  it('fails an archive the reference table lists but the artifact serves empty, naming what needs it', () => {
    const { cache, store } = trimmedModelIndex();
    const checker = new ArtifactChecker(cache, store);
    const chain = 'ITEM_ACTIONS[30875].playerGraphic -> spotanim 3232 -> model 1';

    expect(checker.archive(7, 1, chain)).toBeUndefined();
    expect(checker.missing).toEqual([{ key: '7:1', reason: 'empty (dropped by the trim)', chain }]);
    expect(checker.upstream).toEqual([]);
  });

  it('reports, without failing, an archive upstream never listed', () => {
    const { cache, store } = trimmedModelIndex();
    const checker = new ArtifactChecker(cache, store);

    expect(checker.archive(7, 5, 'npc 1 -> model 5')).toBeUndefined();
    expect(checker.missing).toEqual([]);
    expect(checker.upstream).toEqual([
      { key: '7:5', reason: 'not in the upstream reference table', chain: 'npc 1 -> model 5' },
    ]);
  });
});

/** Serves only `archives` (by `index:archive`), and records the chain of every model and sprite read. */
class FakeArchiveChecker extends ArtifactChecker {
  readonly modelChains: string[] = [];
  readonly spriteChains: string[] = [];

  constructor(private readonly archives: Record<string, Archive>) {
    super({} as CacheSystem, {} as MemoryStore);
  }

  /** The cache `checkRoots` opens its texture and map indices from. */
  readonly cacheSystem = {
    getIndex: (indexId: number) => ({
      table: { named: false },
      archiveExists: (id: number) => `${indexId}:${id}` in this.archives,
      getArchive: (id: number) => this.archives[`${indexId}:${id}`],
      getFile: (id: number, fileId: number) => this.archives[`${indexId}:${id}`]?.getFile(fileId),
    }),
  } as unknown as CacheSystem;

  override archive(indexId: number, archiveId: number, chain: string): Archive | undefined {
    if (indexId === 7) this.modelChains.push(chain);
    if (indexId === 8) this.spriteChains.push(chain);
    return this.archives[`${indexId}:${archiveId}`];
  }
}

function archiveOf(archiveId: number, contents: Record<number, readonly number[]>): Archive {
  const ids = Object.keys(contents).map(Number);
  const files = new Map(ids.map((id) => [id, new ArchiveFile(id, archiveId, Int8Array.from(contents[id]))]));
  return new Archive(
    StringUtil.hashDjb2,
    archiveId,
    Math.max(...ids),
    ids.length,
    Int32Array.from(ids),
    new Int32Array(ids.length),
    files,
  );
}

describe('checkRoots', () => {
  it('follows a runtime-spawned transform loc to the models of every loc its varbit can draw', async () => {
    const locs = archiveOf(6, {
      // Opcode 77: varbit 5, no varp, transforms [2, 3] then the -1 default.
      1: [77, 0, 5, 0xff, 0xff, 1, 0, 2, 0, 3, 0],
      // Opcode 5: one model each.
      2: [5, 1, 0, 20, 0],
      3: [5, 1, 0, 30, 0],
    });
    const checker = new FakeArchiveChecker({ '2:6': locs });

    await checkRoots(checker, checker.cacheSystem, { ...noRoots(), locs: new Map([[1, 'pillar']]) }, 241);

    expect(checker.modelChains).toEqual([
      'pillar -> loc 1 transform -> loc 2 -> model 20',
      'pillar -> loc 1 transform -> loc 3 -> model 30',
    ]);
  });

  it('fails a rooted loc, enum or transform target the trim emptied, naming what needs it', async () => {
    const checker = new FakeArchiveChecker({
      '2:6': archiveOf(6, { 1: [77, 0, 5, 0xff, 0xff, 0, 0, 2, 0], 2: [], 3: [] }),
      '2:8': archiveOf(8, { 906: [] }),
    });
    const roots = { ...noRoots(), locs: new Map([[1, 'pillar']]), enums: new Map([[906, 'SPEC_ENUM']]) };

    await checkRoots(checker, checker.cacheSystem, roots, 241);

    // Loc 3 is emptied too, but nothing needs it.
    const reason = 'empty (dropped by the trim)';
    expect(checker.missing).toEqual([
      { key: 'config 6/2', reason, chain: 'pillar -> loc 1 transform -> loc 2' },
      { key: 'config 8/906', reason, chain: 'SPEC_ENUM -> enum 906' },
    ]);
    expect(checker.upstream).toEqual([]);
  });

  it('fails any empty entry of a config archive that ships whole, rooted or not', async () => {
    const checker = new FakeArchiveChecker({ '2:10': archiveOf(10, { 1: [0], 2: [] }) });

    await checkRoots(checker, checker.cacheSystem, noRoots(), 241);

    expect(checker.missing).toEqual([
      {
        key: 'config 10/2',
        reason: 'empty (dropped by the trim)',
        chain: 'app config archive 10, which ships whole',
      },
    ]);
  });

  it('follows the worn models of the rooted genders only', async () => {
    // Opcodes 23 and 25: the male and female worn models, each model id then a vertical offset.
    const items = archiveOf(10, { 1: [23, 0, 20, 0, 25, 0, 30, 0, 0] });
    const wornBy = async (gender: 0 | 1) => {
      const checker = new FakeArchiveChecker({ '2:10': items });
      const roots = { ...noRoots(), wornItems: new Map([[1, 'gear']]), wornGenders: new Map([[gender, 'body']]) };
      await checkRoots(checker, checker.cacheSystem, roots, 241);
      return checker.modelChains;
    };

    expect(await wornBy(0)).toEqual(['gear -> item 1 worn (gender 0) -> model 20']);
    expect(await wornBy(1)).toEqual(['gear -> item 1 worn (gender 1) -> model 30']);
  });

  it('follows the locs and NPC spawns of a drawn map square, but only the terrain of a ring one', async () => {
    // Loc file: loc 1 (id delta 2) at one tile; spawn file: NPC 5. Both squares hold the same data.
    const square = { 0: [0], 1: [2, 1, 40, 0, 0], 2: [0, 0, 0, 5] };
    const checker = new FakeArchiveChecker({
      '2:6': archiveOf(6, { 1: [5, 1, 0, 20, 0] }),
      '2:9': archiveOf(9, { 5: [1, 1, 0, 50, 0] }),
      '5:257': archiveOf(257, square),
      '5:258': archiveOf(258, square),
    });
    const follow = async (drawn: readonly string[]) => {
      checker.modelChains.length = 0;
      const mapSquares = new Map([
        ['1,1', 'arena'],
        ['1,2', 'arena'],
      ]);
      const drawnMapSquares = new Map(drawn.map((key) => [key, 'arena']));
      await checkRoots(checker, checker.cacheSystem, { ...noRoots(), mapSquares, drawnMapSquares }, 241);
      return checker.modelChains;
    };

    expect(await follow(['1,1'])).toEqual([
      'arena -> map square 1,1 locs -> loc 1 -> model 20',
      'arena -> map square 1,1 npc spawns -> npc 5 -> model 50',
    ]);
    expect(await follow([])).toEqual([]);
  });

  describe('textures', () => {
    // Sprite id, average HSL, opaque, animation direction, animation speed.
    const definition = (spriteId: number) => [0, spriteId, 0, 1, 1, 0, 0];
    // One vertex and one face, whose texture is 16.
    const texturedModel = [0, 1, 2, 64, 64, 64, 0, 16, 0, 0, 0, 0, 0, 0]
      .concat([0, 1, 0, 1, 1, 1, 0, 0, 0, 0])
      .concat([0, 0, 0, 0, 0, 0, 0, 3]);
    const locs = {
      1: [5, 1, 0, 20, 0],
      // Opcode 41: retexture 3 -> 17.
      2: [41, 1, 0, 3, 0, 17, 0],
    };

    it.each([
      ["a kept model's faces", 16, 'pillar -> loc 1 -> model 20 -> texture 16'],
      ["a rooted loc's retexture", 17, 'pillar -> loc 2 retexture -> texture 17'],
      ['any overlay', 18, 'overlay 0 -> texture 18'],
      // Not a root: an imported loadout can hold any item.
      ["any item's retexture", 19, 'item 7 retexture -> texture 19'],
    ])('fails a texture named by %s whose definition the trim emptied', async (_name, textureId, chain) => {
      const definitions = {
        16: definition(160),
        17: definition(170),
        18: definition(180),
        19: definition(190),
        20: [],
      };
      const checker = new FakeArchiveChecker({
        '2:4': archiveOf(4, { 0: [2, 18, 0] }),
        '2:6': archiveOf(6, locs),
        '2:10': archiveOf(10, { 7: [41, 1, 0, 3, 0, 19, 0] }),
        '7:20': archiveOf(20, { 0: texturedModel }),
        '9:0': archiveOf(0, { ...definitions, [textureId]: [] }),
      });
      const roots = {
        ...noRoots(),
        locs: new Map([
          [1, 'pillar'],
          [2, 'pillar'],
        ]),
      };

      await checkRoots(checker, checker.cacheSystem, roots, 241);

      // Texture 20 is emptied too, but nothing names it.
      expect(checker.missing).toEqual([{ key: `texture ${textureId}`, reason: 'empty (dropped by the trim)', chain }]);
      // Every texture still defined has its sprite read, with the chain that needs it.
      expect(checker.spriteChains).toHaveLength(3);
    });

    it('reads the sprite of a needed texture under the chain that needs it', async () => {
      const checker = new FakeArchiveChecker({
        '2:4': archiveOf(4, { 0: [2, 18, 0] }),
        '9:0': archiveOf(0, { 18: definition(80) }),
      });

      await checkRoots(checker, checker.cacheSystem, noRoots(), 241);

      expect(checker.spriteChains).toEqual(['overlay 0 -> texture 18 -> sprite 80']);
    });
  });
});

/** The app's indices, then sound effects (4): every index the trimmed mirror carries, in its order. */
const APP_INDEX_IDS = [0, 1, 2, 5, 7, 8, 9, 22, 4];
/** A reference table that lists no archives. */
const EMPTY_TABLE = [5, 0, 0, 0];

/**
 * A pack whose app indices hold no archives. `tables[i]` is the reference table 255:i (omitted: a
 * dropped archive); `withoutIndex` leaves that index out.
 */
async function packWithTables(tables: Record<number, readonly number[]>, withoutIndex?: number): Promise<Uint8Array> {
  const archives = new Map(Object.entries(tables).map(([id, table]) => [Number(id), Uint8Array.from(table)]));
  const indices = APP_INDEX_IDS.filter((id) => id !== withoutIndex).map(
    (id): PackIndex => ({ id, archiveCount: 1, archives: new Map() }),
  );
  return packIndices([{ id: 255, archiveCount: 23, archives }, ...indices]);
}

const artifactOf = (pack: Uint8Array) => ({
  store: new PackedCacheStore(pack.buffer as ArrayBuffer),
  revision: 241,
});

async function artifactWithTables(...args: Parameters<typeof packWithTables>) {
  return artifactOf(await packWithTables(...args));
}

const validTables = (): Record<number, readonly number[]> =>
  Object.fromEntries(APP_INDEX_IDS.map((indexId) => [indexId, EMPTY_TABLE]));

const keys = (problems: readonly { key: string }[]) => problems.map((problem) => problem.key);

describe('checkArtifact reference tables', () => {
  it('fails reference tables the trim dropped instead of reading every archive as an upstream omission', async () => {
    const report = await checkArtifact(await artifactWithTables({}), onlySpotAnim(1, 'root'));

    expect(keys(report.missing)).toEqual(APP_INDEX_IDS.map((indexId) => `255:${indexId}`));
    expect(report.missing[0].reason).toBe('reference table is empty');
    expect(report.upstream).toEqual([]);
  });

  it('fails one undecodable reference table', async () => {
    const tables = { ...validTables(), 7: [99, 0, 0, 0] };

    const report = await checkArtifact(await artifactWithTables(tables), onlySpotAnim(1, 'root'));

    expect(report.missing).toEqual([
      { key: '255:7', reason: expect.stringContaining('reference table is unreadable'), chain: 'app index 7' },
    ]);
  });

  it('fails an app index the pack leaves out', async () => {
    const report = await checkArtifact(await artifactWithTables(validTables(), 22), onlySpotAnim(1, 'root'));

    expect(report.missing).toEqual([{ key: '255:22', reason: 'index 22 is not in the pack', chain: 'app index 22' }]);
  });

  it('fails startup archives the reference table omits, but not an optional root it omits', async () => {
    const roots = { ...onlySpotAnim(1, 'root'), sprites: new Map([[5, 'optional sprite']]) };

    const report = await checkArtifact(await artifactWithTables(validTables()), roots);

    expect(keys(report.missing)).toEqual([...[1, 3, 4, 6, 8, 9, 10, 12, 13, 34].map((a) => `2:${a}`), '9:0']);
    expect(report.missing[0].reason).toBe('mandatory archive is not in the reference table');
    expect(report.upstream).toEqual([
      { key: '8:5', reason: 'not in the upstream reference table', chain: 'optional sprite -> sprite 5' },
    ]);
  });

  it('fails an app sound effect the reference table omits', async () => {
    const roots = { ...onlySpotAnim(1, 'root'), soundEffects: new Map([[11414, 'ALL_SOUND_IDS']]) };

    const report = await checkArtifact(await artifactWithTables(validTables()), roots);

    expect(report.missing).toContainEqual({
      key: '4:11414',
      reason: 'mandatory archive is not in the reference table',
      chain: 'ALL_SOUND_IDS -> sound effect 11414',
    });
    expect(keys(report.upstream)).not.toContain('4:11414');
  });
});

describe('readArtifact', () => {
  const writeArtifact = async (manifest: object): Promise<string> => {
    tempDir = mkdtempSync(path.join(tmpdir(), 'check-trimmed-cache-'));
    writeFileSync(path.join(tempDir, 'cache.pack'), await packWithTables(validTables()));
    writeFileSync(path.join(tempDir, 'manifest.json'), JSON.stringify(manifest));
    return tempDir;
  };
  const validSha = async () =>
    createHash('sha256')
      .update(await packWithTables(validTables()))
      .digest('hex');

  it('refuses a cache.pack whose sha256 is not the one the manifest names', async () => {
    await expect(readArtifact(await writeArtifact({ packSha256: 'stale' }))).rejects.toThrow(
      'does not match cache.pack',
    );
    await expect(readArtifact(await writeArtifact({ packSha256: await validSha() }))).resolves.toMatchObject({
      revision: 232,
    });
  });

  it('refuses an artifact that still holds the zip the pack replaced', async () => {
    const dir = await writeArtifact({ packSha256: await validSha() });
    writeFileSync(path.join(dir, 'disk.zip'), 'left over');

    await expect(readArtifact(dir)).rejects.toThrow('still holds a disk.zip');
  });
});

describe('checkArtifact chunks', () => {
  it('fails a chunk that does not decompress, whether or not a root needs it', async () => {
    const pack = await packWithTables(validTables());
    pack.fill(0xff, pack.length - 8);

    const report = await checkArtifact(artifactOf(pack), onlySpotAnim(1, 'root'));

    expect(keys(report.missing)).toEqual([...APP_INDEX_IDS].sort((a, b) => a - b).map((indexId) => `255:${indexId}`));
    expect(report.missing[0].reason).toMatch(/^unreadable: /);
    expect(report.missing[0].chain).toBe('artifact archive scan');
  });
});

it('runs on every production build, after the build has copied the mirror into dist', () => {
  const pkg = JSON.parse(readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf-8')) as {
    scripts: { build: string };
  };
  const steps = pkg.scripts.build.split('&&').map((step) => step.trim());

  expect(steps.indexOf('tsx scripts/check-trimmed-cache.ts')).toBeGreaterThan(steps.indexOf('vite build'));
  expect(steps.indexOf('vite build')).toBeGreaterThan(steps.indexOf('tsx scripts/trim-cache.ts'));
});

// The real cache is not in the repository; without a local mirror the guarantee is the build step
// above, which never skips.
describe.skipIf(!hasLocalMirror)('the local trimmed mirror (public/osrs-cache)', () => {
  it('fails with the full chain when an archive a root needs is zeroed', async () => {
    const artifact = await readArtifact(LOCAL_MIRROR);
    const read = artifact.store.read.bind(artifact.store);
    artifact.store.read = (indexId, archiveId) =>
      indexId === 7 && archiveId === 48339 ? new Int8Array(0) : read(indexId, archiveId);

    const report = await checkArtifact(artifact, onlySpotAnim(3232, 'ITEM_ACTIONS[30875].playerGraphic'));

    expect(report.missing).toEqual([
      {
        key: '7:48339',
        reason: 'empty (dropped by the trim)',
        chain: 'ITEM_ACTIONS[30875].playerGraphic -> spotanim 3232 -> model 48339',
      },
    ]);
  }, 60000);

  it('serves every root when it was trimmed from the current trace spec', async (ctx) => {
    const manifest = JSON.parse(readFileSync(path.join(LOCAL_MIRROR, 'manifest.json'), 'utf-8')) as {
      traceSpecHash?: string;
    };
    if (manifest.traceSpecHash !== (await computeTraceSpecHash(REPO_ROOT))) ctx.skip();

    const report = await checkArtifact(
      await readArtifact(LOCAL_MIRROR),
      collectCacheRoots(await discoverCacheUsage(REPO_ROOT)),
    );

    expect(report.missing).toEqual([]);
  }, 120000);
});
