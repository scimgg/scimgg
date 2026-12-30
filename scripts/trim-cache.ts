/**
 * Build-time cache trimmer.
 *
 * Runs after `scripts/fetch-cache.ts` during `npm run setup`. Reads the full
 * OSRS cache from `public/osrs-cache/disk.zip` (~200 MB), follows every root in
 * `collectCacheRoots` (the runtime data registries plus src/ literals) through the
 * production loaders while instrumenting their reads, then replaces `disk.zip` with
 * `cache.pack`, holding only the archives those reads touched.
 *
 * Four kinds of kept archive are also rewritten, none of which changes an id, a count or an order
 * the client can see:
 *   - config archives in `CUT_CONFIG_ARCHIVES`, and the texture definitions (9:0): entries nothing
 *     reads are emptied. A zero-length file means "dropped by the trim", like a zeroed idx entry;
 *   - reference tables (255:x): CRCs, revisions, whirlpools and sizes, which the client never reads,
 *     are zeroed (cacheArchiveRewrites.ts);
 *   - skeletal keyframes (index 22): curves are stored in a more compressible form that decodes to
 *     the same samples (compactKeyframes.ts).
 *
 * The kept archives are first written as a RuneTek-5 cache (dat2 + idxN + idx255,
 * gzip containers only) of just the indices the app loads, and validated in that
 * form. That cache is then packed (packCache.ts) into the single Brotli file the
 * browser downloads and reads through `PackedCacheStore`, after checking that both
 * forms answer every read alike. Untraced archive ids are sparse holes (length=0,
 * sector=0) in the idxN files and read back empty from either form, which is fine
 * only as long as the roots name everything the runtime can request.
 * `cacheRoots.test.ts` holds the roots to the id-bearing data in src/.
 *
 * Failure model:
 *   - It is idempotent: when the mirror is already trimmed for the current
 *     trace spec it short-circuits. A trimmed mirror cannot be trimmed again;
 *     fetch-cache stages the full cache over it first (`--force` there).
 *   - After trimming, the script self-validates by replaying the same
 *     scenarios against the trimmed cache. An archive that comes back empty,
 *     or a needed config entry or texture definition that is not byte for
 *     byte the upstream one, fails the build, because that means the trimmed
 *     cache is missing data the live app would request.
 *   - `check-trimmed-cache.ts` then checks the built artifact itself, on every
 *     build, including one that skipped this step because the cache was already
 *     trimmed (for example a stale local mirror).
 *
 * Idempotency invariant:
 *   - `fetch-cache.ts` overwrites `manifest.json` (and `disk.zip`) whenever
 *     the upstream cache or the trace spec changes, which clears the `trimmed` flag and
 *     causes us to re-trim against the new cache.
 */

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import JSZip from 'jszip';
import type { CacheInfo } from '../src/rs/cache/CacheInfo';
import { CacheSystem } from '../src/rs/cache/CacheSystem';
import { MemoryStore } from '../src/rs/cache/store/MemoryStore';
import { TracingStore } from '../src/rs/cache/store/TracingStore';
import { Brotli } from '../src/rs/compression/Brotli';
import { Bzip2 } from '../src/rs/compression/Bzip2';
import { ArchiveEnumTypeLoader } from '../src/rs/config/enumtype/EnumTypeLoader';
import { ArchiveIdentKitLoader } from '../src/rs/config/identkit/IdentKitLoader';
import { LocModelLoader } from '../src/rs/config/loctype/LocModelLoader';
import { LocModelType } from '../src/rs/config/loctype/LocModelType';
import type { LocType } from '../src/rs/config/loctype/LocType';
import { ArchiveLocTypeLoader } from '../src/rs/config/loctype/LocTypeLoader';
import { ArchiveNpcTypeLoader } from '../src/rs/config/npctype/NpcTypeLoader';
import { ArchiveObjTypeLoader } from '../src/rs/config/objtype/ObjTypeLoader';
import { ArchiveSeqTypeLoader } from '../src/rs/config/seqtype/SeqTypeLoader';
import { ArchiveSpotAnimTypeLoader } from '../src/rs/config/spotanimtype/SpotAnimTypeLoader';
import { ArchiveStructTypeLoader } from '../src/rs/config/structtype/StructTypeLoader';
import { MapLoader } from '../src/rs/map/MapLoader';
import { IndexModelLoader } from '../src/rs/model/ModelLoader';
import { NpcModelLoader } from '../src/rs/model/NpcModelLoader';
import { DEFAULT_MALE_APPEARANCE, type PlayerEquipment, PlayerModelLoader } from '../src/rs/model/PlayerModelLoader';
import { SpotAnimModelLoader } from '../src/rs/model/SpotAnimModelLoader';
import { IndexSeqBaseLoader } from '../src/rs/model/seq/SeqBaseLoader';
import { Dat2SeqFrameLoader } from '../src/rs/model/seq/SeqFrameLoader';
import { IndexSkeletalSeqLoader } from '../src/rs/model/skeletal/SkeletalSeqLoader';
import { SpriteLoader } from '../src/rs/sprite/SpriteLoader';
import { SpriteTextureLoader } from '../src/rs/texture/SpriteTextureLoader';
import { blankArchiveFiles, blankReferenceTable } from './cacheArchiveRewrites';
import {
  APP_CONFIG_ARCHIVES,
  type CUT_CONFIG_ARCHIVES,
  collectCacheRoots,
  MIRROR_INDICES,
  SOUND_EFFECT_INDEX,
} from './cacheRoots';
import { collectConfigTextures, textureIdsOf } from './cacheTextures';
import { compactKeyframes } from './compactKeyframes';
import { computeTraceSpecHash, discoverCacheUsage, parseMapSquare } from './discoverCacheUsage';
import { gzipBzip2Container, rewriteContainer } from './gzipCacheContainers';
import { assertPackMatchesStore, packStore } from './packCache';
import {
  type Manifest,
  MIRROR_DISK_ZIP_PATH,
  MIRROR_KEYS_PATH,
  MIRROR_MANIFEST_PATH,
  MIRROR_PACK_PATH,
} from './pinnedCache';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

const FRAMES_INDEX = 0;
const BASES_INDEX = 1;
const CONFIG_INDEX = 2;
const MAP_INDEX = 5;
const MODEL_INDEX = 7;
const SPRITES_INDEX = 8;
const TEXTURES_INDEX = 9;
const ANIM_KEY_FRAMES_INDEX = 22;
const REFERENCE_TABLES_INDEX = 255;

const INDICES_TO_LOAD = [...MIRROR_INDICES];

// Archive ids inside CONFIG_INDEX that the trace constructs loaders from.
const IDK_ARCHIVE = 3;
const LOC_ARCHIVE = 6;
const ENUM_ARCHIVE = 8;
const NPC_ARCHIVE = 9;
const OBJ_ARCHIVE = 10;
const SEQ_ARCHIVE = 12;
const SPOTANIM_ARCHIVE = 13;
const STRUCT_ARCHIVE = 34;

const DEFAULT_REVISION = 232;

// Sector layout (RuneTek-5 dat2). Mirrors `Sector.ts` constants but lives
// here too because the rewrite logic does raw byte work.
const SECTOR_SIZE = 520;
const HEADER_SIZE = 8;
const EXT_HEADER_SIZE = 10;
const DATA_SIZE = 512;
const EXT_DATA_SIZE = 510;
const IDX_ENTRY_SIZE = 6;

async function main(): Promise<void> {
  if (!existsSync(MIRROR_MANIFEST_PATH)) {
    throw new Error(`[trim-cache] Expected ${MIRROR_MANIFEST_PATH} to exist. Run 'tsx scripts/fetch-cache.ts' first.`);
  }

  const manifest = readManifest();
  const traceSpecHash = await computeTraceSpecHash(REPO_ROOT);
  if (manifest.trimmed) {
    if (manifest.traceSpecHash === traceSpecHash && existsSync(MIRROR_PACK_PATH)) {
      console.log(
        `[trim-cache] Already trimmed and up to date (cache ${manifest.id}, ${formatBytes(
          statSync(MIRROR_PACK_PATH).size,
        )}). Skipping.`,
      );
      return;
    }
    // Only the full cache can be trimmed, and fetch-cache, which setup runs first, stages it over a
    // mirror like this one. Hitting this means the trim was run by hand.
    throw new Error(
      `[trim-cache] The mirror is stale (its trace spec is ${manifest.traceSpecHash ?? 'none'}, the source's ` +
        `${traceSpecHash}) and already trimmed, so it cannot be trimmed again. Run 'npm run setup', or ` +
        `'tsx scripts/fetch-cache.ts' and then the trim.`,
    );
  }

  const fullZipSize = statSync(MIRROR_DISK_ZIP_PATH).size;
  console.log(`[trim-cache] Trimming ${MIRROR_DISK_ZIP_PATH} (cache ${manifest.id}, ${formatBytes(fullZipSize)})`);

  const fullZipBytes = readFileSync(MIRROR_DISK_ZIP_PATH);
  const files = await extractCacheFiles(fullZipBytes);
  console.log(`[trim-cache] Loaded ${files.size} cache file(s) from zip.`);

  const revision = pickRevision(manifest);
  const xteas = readXteaKeys();

  await Promise.all([Bzip2.initWasm(), Brotli.init()]);

  const { trace, requiredNonEmpty, keptFiles } = await runTrace(files, revision, xteas);
  console.log(
    `[trim-cache] Trace recorded ${trace.length} unique (indexId, archiveId) reads ` +
      `(${requiredNonEmpty.size} non-empty in upstream, must survive trim).`,
  );

  const { newDat2, newIdxFiles, perIndexCounts } = buildTrimmedFiles(files, trace, keptFiles);

  const trimmedFiles = composeTrimmedFiles(newDat2, newIdxFiles);
  await validateAgainstTrimmed(files, trimmedFiles, revision, xteas, requiredNonEmpty, keptFiles);
  console.log('[trim-cache] Self-validation pass: trimmed cache satisfies all traced reads.');

  const trimmedStore = MemoryStore.fromFiles(trimmedFiles, INDICES_TO_LOAD);
  const pack = await packStore(trimmedStore, INDICES_TO_LOAD);
  const compared = assertPackMatchesStore(pack, trimmedStore, INDICES_TO_LOAD);
  console.log(`[trim-cache] Self-validation pass: all ${compared} archives read back from cache.pack unchanged.`);

  const { diskZipSha256, diskZipBytes, ...entry } = manifest;
  const updatedManifest: Manifest = {
    ...entry,
    packSha256: createHash('sha256').update(pack).digest('hex'),
    packBytes: pack.length,
    // What the app's download progress counts up to.
    size: pack.length,
    trimmed: true,
    trimmedAt: new Date().toISOString(),
    trimmedFromSha256: diskZipSha256,
    trimmedFromBytes: diskZipBytes,
    trimTraceCount: trace.length,
    traceSpecHash,
  };
  // The full zip goes last: until the manifest names the pack, a run that stops here starts over from it.
  writeFileSync(MIRROR_PACK_PATH, pack);
  writeFileSync(MIRROR_MANIFEST_PATH, `${JSON.stringify(updatedManifest, null, 2)}\n`);
  rmSync(MIRROR_DISK_ZIP_PATH);

  printSizeReport(fullZipSize, pack.length, perIndexCounts, files, newDat2.byteLength);
}

function readManifest(): Manifest {
  return JSON.parse(readFileSync(MIRROR_MANIFEST_PATH, 'utf-8')) as Manifest;
}

function pickRevision(manifest: Manifest): number {
  const major = manifest.builds?.[0]?.major;
  return typeof major === 'number' && Number.isFinite(major) && major > 0 ? major : DEFAULT_REVISION;
}

interface XteaEntry {
  mapsquare?: number;
  key?: number[];
}

function readXteaKeys(): Map<number, number[]> {
  const out = new Map<number, number[]>();
  if (!existsSync(MIRROR_KEYS_PATH)) return out;
  const raw = JSON.parse(readFileSync(MIRROR_KEYS_PATH, 'utf-8')) as unknown;
  if (!Array.isArray(raw)) return out;
  for (const entry of raw as XteaEntry[]) {
    if (
      entry &&
      typeof entry.mapsquare === 'number' &&
      Array.isArray(entry.key) &&
      entry.key.length === 4 &&
      entry.key.every((n) => typeof n === 'number')
    ) {
      out.set(entry.mapsquare, entry.key as number[]);
    }
  }
  return out;
}

async function extractCacheFiles(zipBytes: Buffer): Promise<Map<string, ArrayBuffer>> {
  const zip = await JSZip.loadAsync(zipBytes);
  const out = new Map<string, ArrayBuffer>();
  for (const [relativePath, entry] of Object.entries(zip.files)) {
    if (entry.dir) continue;
    const fileName = path.basename(relativePath);
    if (!fileName.startsWith('main_file_cache.')) continue;
    out.set(fileName, await entry.async('arraybuffer'));
  }
  if (!out.has('main_file_cache.dat2')) {
    throw new Error('[trim-cache] disk.zip missing main_file_cache.dat2');
  }
  return out;
}

interface TraceEntry {
  indexId: number;
  archiveId: number;
}

/** `index:archive` -> the ids of the files to keep, for each archive the trim cuts file by file. */
type KeptFiles = ReadonlyMap<string, ReadonlySet<number>>;

interface TraceResult {
  trace: TraceEntry[];
  keptFiles: KeptFiles;
  /**
   * Subset of `trace` whose archive returned non-empty data when read from the
   * full upstream cache. These are the archives the trimmed cache MUST also
   * serve - any of them coming back as a sparse hole during self-validation is
   * a hard failure.
   */
  requiredNonEmpty: Set<string>;
}

async function runTrace(
  files: Map<string, ArrayBuffer>,
  revision: number,
  xteas: Map<number, number[]>,
): Promise<TraceResult> {
  const baseStore = MemoryStore.fromFiles(files, INDICES_TO_LOAD);
  const tracingStore = new TracingStore(baseStore);
  const keptFiles = await traceScenarios(tracingStore, revision, xteas);
  const trace = tracingStore.getTrace();
  const missing = new Set(tracingStore.getMissingArchives().map((m) => `${m.indexId}:${m.archiveId}`));
  const requiredNonEmpty = new Set<string>();
  for (const { indexId, archiveId } of trace) {
    const key = `${indexId}:${archiveId}`;
    if (!missing.has(key)) requiredNonEmpty.add(key);
  }
  return { trace, requiredNonEmpty, keptFiles };
}

async function traceScenarios(store: TracingStore, revision: number, xteas: Map<number, number[]>): Promise<KeptFiles> {
  const usage = await discoverCacheUsage(REPO_ROOT);
  console.log(
    `[trim-cache] Discovered from src/: ${usage.counts.npcIds} npcIds, ` +
      `${usage.counts.spotAnimIds} spotAnimIds, ${usage.counts.spriteIds} spriteIds, ` +
      `${usage.counts.seqIds} seqIds, ${usage.counts.itemIds} itemIds, ` +
      `${usage.counts.mapSquares} mapSquares (scanned ${usage.filesScanned} files)`,
  );
  const roots = collectCacheRoots(usage);
  console.log(
    `[trim-cache] Roots (registries + src literals): ${roots.npcs.size} npcs, ${roots.spotAnims.size} spotanims, ` +
      `${roots.seqs.size} seqs, ${roots.wornItems.size} worn items, ${roots.droppedItems.size} droppable items, ` +
      `${roots.locs.size} locs, ${roots.sprites.size} sprites, ${roots.soundEffects.size} sound effects, ` +
      `${roots.mapSquares.size} map squares (${roots.drawnMapSquares.size} drawn)`,
  );

  const cacheSystem = new CacheSystem(CacheSystem.loadIndicesFromStore('dat2', store));

  const cacheInfo: CacheInfo = {
    name: 'osrs',
    game: 'oldschool',
    environment: 'live',
    revision,
    timestamp: new Date().toISOString(),
    size: 0,
  };

  const configIndex = cacheSystem.getIndex(CONFIG_INDEX);
  const archives = new Map<number, ReturnType<typeof configIndex.getArchive>>();
  for (const archiveId of APP_CONFIG_ARCHIVES) {
    archives.set(archiveId, configIndex.getArchive(archiveId));
  }

  const modelIndex = cacheSystem.getIndex(MODEL_INDEX);
  const framesIndex = cacheSystem.getIndex(FRAMES_INDEX);
  const basesIndex = cacheSystem.getIndex(BASES_INDEX);
  const animKeyFramesIndex = cacheSystem.getIndex(ANIM_KEY_FRAMES_INDEX);
  const spritesIndex = cacheSystem.getIndex(SPRITES_INDEX);
  const texturesIndex = cacheSystem.getIndex(TEXTURES_INDEX);
  const mapIndex = cacheSystem.getIndex(MAP_INDEX);

  const locTypeLoader = new ArchiveLocTypeLoader(cacheInfo, archives.get(LOC_ARCHIVE)!);
  const npcTypeLoader = new ArchiveNpcTypeLoader(cacheInfo, archives.get(NPC_ARCHIVE)!);
  const objTypeLoader = new ArchiveObjTypeLoader(cacheInfo, archives.get(OBJ_ARCHIVE)!);
  const seqTypeLoader = new ArchiveSeqTypeLoader(cacheInfo, archives.get(SEQ_ARCHIVE)!);
  const spotAnimTypeLoader = new ArchiveSpotAnimTypeLoader(cacheInfo, archives.get(SPOTANIM_ARCHIVE)!);
  const identKitLoader = new ArchiveIdentKitLoader(cacheInfo, archives.get(IDK_ARCHIVE)!);
  const enumTypeLoader = new ArchiveEnumTypeLoader(cacheInfo, archives.get(ENUM_ARCHIVE)!);
  // Nothing in src/ loads a struct yet; one a trace step loads here is kept like any loc or enum.
  const structTypeLoader = new ArchiveStructTypeLoader(cacheInfo, archives.get(STRUCT_ARCHIVE)!);

  const modelLoader = new IndexModelLoader(modelIndex);
  const seqBaseLoader = new IndexSeqBaseLoader(cacheInfo, basesIndex);
  const seqFrameLoader = new Dat2SeqFrameLoader(cacheInfo, framesIndex, seqBaseLoader);
  const skeletalSeqLoader = new IndexSkeletalSeqLoader(animKeyFramesIndex, seqBaseLoader);

  const npcModelLoader = new NpcModelLoader(npcTypeLoader, modelLoader);
  const spotAnimModelLoader = new SpotAnimModelLoader(spotAnimTypeLoader, modelLoader, seqTypeLoader, seqFrameLoader);
  const playerModelLoader = new PlayerModelLoader(objTypeLoader, identKitLoader, modelLoader);
  const locModelLoader = new LocModelLoader(
    cacheInfo,
    archives.get(LOC_ARCHIVE)!,
    modelIndex,
    archives.get(SEQ_ARCHIVE)!,
    framesIndex,
    basesIndex,
  );

  const warmupSeq = (seqId: number): void => {
    if (seqId < 0) return;
    safe(() => {
      const seqType = seqTypeLoader.load(seqId);
      if (seqType.isSkeletalSeq()) {
        safe(() => skeletalSeqLoader.load(seqType.skeletalId));
      } else if (seqType.frameIds) {
        for (const frameId of seqType.frameIds) {
          if (frameId >= 0) safe(() => seqFrameLoader.load(frameId));
        }
      }
    });
  };

  console.log('[trim-cache] Tracing enums + minimap sprites...');
  for (const enumId of roots.enums.keys()) enumTypeLoader.load(enumId);
  for (const spriteId of roots.sprites.keys()) {
    safe(() => SpriteLoader.loadIntoIndexedSprite(spritesIndex, spriteId));
  }

  console.log(`[trim-cache] Tracing ${roots.soundEffects.size} sound effect(s)...`);
  const soundEffectIndex = cacheSystem.getIndex(SOUND_EFFECT_INDEX);
  for (const soundId of roots.soundEffects.keys()) {
    safe(() => soundEffectIndex.getFile(soundId, 0));
  }

  console.log('[trim-cache] Tracing default identkits...');
  for (const kitId of roots.identKits.keys()) {
    safe(() => identKitLoader.load(kitId));
  }

  console.log('[trim-cache] Tracing maps + locs + NPC spawns...');
  const mapLoader = new MapLoader(mapIndex, revision);
  for (const square of roots.mapSquares.keys()) {
    const [mapX, mapY] = parseMapSquare(square);
    const mapsquare = (mapX << 8) | mapY;
    const xtea = xteas.get(mapsquare);
    await safeAsync(() => mapLoader.loadMapSquare(mapX, mapY, xtea));
    // The renderer reads only terrain from the ring around the squares it draws.
    if (!roots.drawnMapSquares.has(square)) continue;
    const locs = await safeAsync(() => mapLoader.loadLocations(mapX, mapY, xtea));
    if (locs?.locations) {
      const locIds = new Set(locs.locations.map((l) => l.id));
      for (const locId of locIds) {
        await safeAsync(async () => {
          await locModelLoader.loadLocMesh(locId, LocModelType.NORMAL, 0, 0, 0, 0);
        });
        safe(() => {
          const locType = locTypeLoader.load(locId);
          if (locType.models) {
            for (const group of locType.models) {
              for (const modelId of group) {
                safe(() => modelLoader.getModel(modelId));
              }
            }
          }
          if (locType.seqId !== undefined && locType.seqId >= 0) {
            warmupSeq(locType.seqId);
          }
          if (locType.randomSeqIds) {
            for (const sid of locType.randomSeqIds) warmupSeq(sid);
          }
        });
      }
    }
    const npcSpawns = await safeAsync(() => mapLoader.loadNpcSpawns(mapX, mapY, xtea));
    if (npcSpawns?.spawns) {
      for (const spawn of npcSpawns.spawns) {
        traceNpc(spawn.id, npcTypeLoader, npcModelLoader, modelLoader, warmupSeq);
      }
    }
  }

  // Locs spawned at runtime rather than read from a map square (scene objects via
  // SceneObjectController, lobby portals). Mirrors the SceneObjectRenderer paths: animated locs
  // (locType.seqId >= 0) bake via loadAnimatedLocMeshFrames, static ones via loadLocMesh. A
  // transform loc (LocType.transforms) draws one of its targets, chosen by its varbit at runtime,
  // so every target is traced the same way; SceneObjectRenderer resolves one level, so do we.
  const traceRuntimeLoc = (locId: number): LocType | undefined => {
    let locType: LocType;
    try {
      locType = locTypeLoader.load(locId);
    } catch {
      return undefined;
    }
    const { seqId, models, randomSeqIds } = locType;
    safe(() => {
      safe(() => locModelLoader.loadLocMesh(locId, LocModelType.NORMAL, 0, 0, 0, 0));
      if (seqId !== undefined && seqId >= 0) {
        safe(() => locModelLoader.loadAnimatedLocMeshFrames(locId, LocModelType.NORMAL, 0, seqId));
        warmupSeq(seqId);
      }
      for (const group of models ?? []) {
        for (const modelId of group) {
          safe(() => modelLoader.getModel(modelId));
        }
      }
      for (const sid of randomSeqIds ?? []) warmupSeq(sid);
    });
    return locType;
  };
  console.log(`[trim-cache] Tracing ${roots.locs.size} runtime-spawned loc id(s)...`);
  for (const locId of roots.locs.keys()) {
    const locType = traceRuntimeLoc(locId);
    for (const targetId of new Set(locType?.transforms ?? [])) {
      if (targetId >= 0) traceRuntimeLoc(targetId);
    }
  }

  console.log('[trim-cache] Tracing NPC types...');
  for (const npcId of roots.npcs.keys()) {
    traceNpc(npcId, npcTypeLoader, npcModelLoader, modelLoader, warmupSeq);
  }

  console.log('[trim-cache] Tracing spotanims...');
  for (const spotAnimId of roots.spotAnims.keys()) {
    traceSpotAnim(spotAnimId, spotAnimModelLoader, modelLoader, warmupSeq);
  }
  for (const modelId of roots.models.keys()) safe(() => modelLoader.getModel(modelId));

  console.log('[trim-cache] Tracing sequences...');
  for (const seqId of roots.seqs.keys()) {
    warmupSeq(seqId);
  }

  console.log(`[trim-cache] Tracing ${roots.wornItems.size} wearable item(s)...`);
  for (const itemId of roots.wornItems.keys()) {
    // PlayerModelLoader pulls model ids straight from ObjType and places them by wear position,
    // so the weapon slot traces every item's reads whatever slot it really occupies.
    for (const gender of roots.wornGenders.keys()) {
      safe(() => {
        const equipment: PlayerEquipment = { weapon: itemId };
        playerModelLoader.loadPlayerModel({ ...DEFAULT_MALE_APPEARANCE, gender }, equipment);
      });
    }
  }

  // `inventoryModel` is read only by GroundItemRenderer: item icons are mirrored PNGs under
  // public/assets/items/, and worn models come from ObjType's separate male/female fields.
  console.log(`[trim-cache] Tracing ground-item models for ${roots.droppedItems.size} droppable item(s)...`);
  for (const itemId of roots.droppedItems.keys()) {
    safe(() => {
      const obj = objTypeLoader.load(itemId);
      if (obj.inventoryModel >= 0) {
        safe(() => modelLoader.getModel(obj.inventoryModel));
      }
    });
  }

  // Last, since a texture is kept for the models traced above.
  console.log('[trim-cache] Tracing textures...');
  const textureIds = new Set(collectConfigTextures((archiveId) => archives.get(archiveId), cacheInfo).keys());
  const addTextures = (values: ArrayLike<number> | undefined): void => {
    for (const id of textureIdsOf(values)) textureIds.add(id);
  };
  for (const locType of locTypeLoader.cache.values()) addTextures(locType.retextureTo);
  for (const { indexId, archiveId } of store.getTrace()) {
    if (indexId === MODEL_INDEX) safe(() => addTextures(modelLoader.getModel(archiveId)?.faceTextures));
  }
  const textureLoader = SpriteTextureLoader.load(texturesIndex, spritesIndex);
  for (const textureId of textureIds) safe(() => textureLoader.loadTextureSprite(textureId));
  console.log(`[trim-cache] ${textureIds.size} of ${textureLoader.getTextureIds().length} texture(s) needed.`);

  // Every entry a trace step above loaded, by config archive. Items (10) are not cut to theirs:
  // imported loadouts and setup links can hold any item id (see CUT_CONFIG_ARCHIVES).
  const keptConfigFiles: Record<(typeof CUT_CONFIG_ARCHIVES)[number], ReadonlySet<number>> = {
    [LOC_ARCHIVE]: new Set(locTypeLoader.cache.keys()),
    [ENUM_ARCHIVE]: new Set(enumTypeLoader.cache.keys()),
    [STRUCT_ARCHIVE]: new Set(structTypeLoader.cache.keys()),
  };
  return new Map([
    ...Object.entries(keptConfigFiles).map(([archiveId, ids]) => [`${CONFIG_INDEX}:${archiveId}`, ids] as const),
    [`${TEXTURES_INDEX}:0`, textureIds],
  ]);
}

function traceNpc(
  npcId: number,
  npcTypeLoader: ArchiveNpcTypeLoader,
  npcModelLoader: NpcModelLoader,
  modelLoader: IndexModelLoader,
  warmupSeq: (seqId: number) => void,
): void {
  safe(() => {
    const npcType = npcTypeLoader.load(npcId);
    if (npcType.modelIds) {
      for (const id of npcType.modelIds) {
        safe(() => modelLoader.getModel(id));
      }
    }
    for (const seqId of [
      npcType.idleSeqId,
      npcType.walkSeqId,
      npcType.walkBackSeqId,
      npcType.walkLeftSeqId,
      npcType.walkRightSeqId,
      npcType.turnLeftSeqId,
      npcType.turnRightSeqId,
      npcType.runSeqId,
      npcType.runBackSeqId,
      npcType.runLeftSeqId,
      npcType.runRightSeqId,
      npcType.crawlSeqId,
      npcType.crawlBackSeqId,
      npcType.crawlLeftSeqId,
      npcType.crawlRightSeqId,
    ]) {
      warmupSeq(seqId);
    }
  });
  safe(() => npcModelLoader.loadNpcType(npcId));
}

function traceSpotAnim(
  spotAnimId: number,
  spotAnimModelLoader: SpotAnimModelLoader,
  modelLoader: IndexModelLoader,
  warmupSeq: (seqId: number) => void,
): void {
  safe(() => {
    const spotAnimType = spotAnimModelLoader.loadSpotAnimType(spotAnimId);
    if (!spotAnimType) return;
    if (spotAnimType.modelId !== undefined && spotAnimType.modelId >= 0) {
      safe(() => modelLoader.getModel(spotAnimType.modelId));
    }
    if (typeof spotAnimType.sequenceId === 'number') warmupSeq(spotAnimType.sequenceId);
  });
  safe(() => spotAnimModelLoader.loadSpotAnimModelData(spotAnimId));
  safe(() => spotAnimModelLoader.loadAnimatedSpotAnim(spotAnimId));
}

interface TrimResult {
  newDat2: Buffer;
  newIdxFiles: Map<number, Buffer>;
  perIndexCounts: Map<number, { traced: number; written: number; total: number }>;
}

/** How the trim rewrites a kept archive's decoded data, or undefined to keep it as it is. */
function archiveRewrite(
  upstream: CacheSystem,
  keptFiles: KeptFiles,
  indexId: number,
  archiveId: number,
): ((data: Uint8Array) => Uint8Array) | undefined {
  if (indexId === REFERENCE_TABLES_INDEX) return blankReferenceTable;
  const key = `${indexId}:${archiveId}`;
  const kept = keptFiles.get(key);
  if (kept) {
    const fileIds = upstream.getIndex(indexId).getFileIds(archiveId) ?? [];
    return (data) => blankArchiveFiles(data, fileIds, kept, key);
  }
  if (indexId === ANIM_KEY_FRAMES_INDEX) {
    // With one file the archive's data is that file; with more it would end in a size table.
    const fileCount = upstream.getIndex(indexId).getFileCount(archiveId);
    if (fileCount !== 1) throw new Error(`keyframe archive ${key} holds ${fileCount} files, not 1`);
    return compactKeyframes;
  }
  return undefined;
}

function buildTrimmedFiles(files: Map<string, ArrayBuffer>, trace: TraceEntry[], keptFiles: KeptFiles): TrimResult {
  const upstream = CacheSystem.fromMap('dat2', files, INDICES_TO_LOAD);
  const origDat2 = files.get('main_file_cache.dat2');
  if (!origDat2) {
    throw new Error('[trim-cache] disk.zip missing main_file_cache.dat2');
  }
  const origDat2Bytes = new Uint8Array(origDat2);
  const tracesByIndex = groupTraceByIndex(trace);
  const indexIdsToProcess = Array.from(tracesByIndex.keys()).sort((a, b) => {
    if (a === 255) return -1;
    if (b === 255) return 1;
    return a - b;
  });

  // Sector 0 is reserved; leave a 520-byte zero block at the start so that
  // unwritten idx entries (size=0, sector=0) cannot accidentally be valid.
  const chunks: Buffer[] = [Buffer.alloc(SECTOR_SIZE)];
  let nextSectorPos = 1;

  const newIdxFiles = new Map<number, Buffer>();
  const perIndexCounts = new Map<number, { traced: number; written: number; total: number }>();

  for (const indexId of indexIdsToProcess) {
    const archiveIds = tracesByIndex.get(indexId) ?? [];
    if (archiveIds.length === 0) continue;

    const idxFileName = idxFileFor(indexId);
    const origIdx = files.get(idxFileName);
    if (!origIdx) {
      console.warn(`[trim-cache] Missing ${idxFileName}; skipping index ${indexId}`);
      continue;
    }
    const origIdxBytes = new Uint8Array(origIdx);
    const totalArchives = Math.floor(origIdxBytes.byteLength / IDX_ENTRY_SIZE);
    // Match original idx size so untraced reads hit sparse holes (size=0,sector=0)
    // instead of throwing `Invalid ptr` from MemoryStore. Compresses to ~nothing.
    const newIdx = Buffer.alloc(origIdxBytes.byteLength);

    let writtenCount = 0;
    const sectorIndexId = indexId;

    for (const archiveId of archiveIds) {
      try {
        const idxOffset = archiveId * IDX_ENTRY_SIZE;
        if (idxOffset + IDX_ENTRY_SIZE > origIdxBytes.byteLength) {
          continue;
        }

        const origSize = readMedium(origIdxBytes, idxOffset);
        const origStartSector = readMedium(origIdxBytes, idxOffset + 3);
        if (origSize === 0 || origStartSector === 0) {
          continue;
        }

        const extended = archiveId > 65535;
        const headerSize = extended ? EXT_HEADER_SIZE : HEADER_SIZE;
        const dataSize = extended ? EXT_DATA_SIZE : DATA_SIZE;

        // Read the whole container out of its source sector chain, checking every header.
        const source = new Uint8Array(origSize);
        let copied = 0;
        let sourceSector = origStartSector;
        for (let chunkId = 0; copied < origSize; chunkId++) {
          if (sourceSector <= 0) {
            throw new Error(`Invalid sector chain for ${indexId}:${archiveId} at chunk ${chunkId}`);
          }
          const sourceOffset = sourceSector * SECTOR_SIZE;
          if (sourceOffset + SECTOR_SIZE > origDat2Bytes.byteLength) {
            throw new Error(`Sector out of bounds for ${indexId}:${archiveId} (sector=${sourceSector})`);
          }

          const sourceArchiveId = extended
            ? readUint32BE(origDat2Bytes, sourceOffset)
            : (origDat2Bytes[sourceOffset] << 8) | origDat2Bytes[sourceOffset + 1];
          const sourceChunk = extended
            ? (origDat2Bytes[sourceOffset + 4] << 8) | origDat2Bytes[sourceOffset + 5]
            : (origDat2Bytes[sourceOffset + 2] << 8) | origDat2Bytes[sourceOffset + 3];
          const sourceIndexId = origDat2Bytes[sourceOffset + (extended ? 9 : 7)];

          if (sourceArchiveId !== archiveId) {
            throw new Error(`Archive mismatch for ${indexId}:${archiveId}; header has ${sourceArchiveId}`);
          }
          if (sourceChunk !== chunkId) {
            throw new Error(`Chunk mismatch for ${indexId}:${archiveId}; expected ${chunkId} got ${sourceChunk}`);
          }
          if (sourceIndexId !== sectorIndexId && sourceIndexId !== sectorIndexId + 1) {
            throw new Error(
              `Index mismatch for ${indexId}:${archiveId}; expected ${sectorIndexId} got ${sourceIndexId}`,
            );
          }

          const length = Math.min(dataSize, origSize - copied);
          const dataStart = sourceOffset + headerSize;
          source.set(origDat2Bytes.subarray(dataStart, dataStart + length), copied);
          copied += length;
          sourceSector = readMedium(origDat2Bytes, sourceOffset + (extended ? 6 : 4));
        }

        const key = `${indexId}:${archiveId}`;
        const rewrite = archiveRewrite(upstream, keptFiles, indexId, archiveId);
        const container = rewrite ? rewriteContainer(source, key, rewrite) : gzipBzip2Container(source, key);
        const newStartSector = nextSectorPos;
        let written = 0;
        for (let chunkId = 0; written < container.length; chunkId++) {
          const length = Math.min(dataSize, container.length - written);
          const hasMore = written + length < container.length;
          const newSector = Buffer.alloc(SECTOR_SIZE);
          if (extended) {
            newSector.writeUInt32BE(archiveId, 0);
            newSector.writeUInt16BE(chunkId, 4);
            writeMedium(newSector, 6, hasMore ? nextSectorPos + 1 : 0);
            newSector[9] = sectorIndexId;
          } else {
            newSector.writeUInt16BE(archiveId, 0);
            newSector.writeUInt16BE(chunkId, 2);
            writeMedium(newSector, 4, hasMore ? nextSectorPos + 1 : 0);
            newSector[7] = sectorIndexId;
          }
          newSector.set(container.subarray(written, written + length), headerSize);
          chunks.push(newSector);
          nextSectorPos++;
          written += length;
        }

        writeMedium(newIdx, idxOffset, container.length);
        writeMedium(newIdx, idxOffset + 3, newStartSector);
        writtenCount++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        throw new Error(
          `[trim-cache] Failed rebuilding traced archive ${indexId}:${archiveId}: ${message}. ` +
            `A traced archive that cannot be rewritten would become a sparse hole in the trimmed cache, ` +
            `causing runtime failures. Aborting the trim.`,
        );
      }
    }

    newIdxFiles.set(indexId, newIdx);
    perIndexCounts.set(indexId, {
      traced: archiveIds.length,
      written: writtenCount,
      total: totalArchives,
    });
  }

  return { newDat2: Buffer.concat(chunks), newIdxFiles, perIndexCounts };
}

/** The trimmed cache is only dat2 and the index files it rewrote: idx255 and the app indices. */
function composeTrimmedFiles(newDat2: Buffer, newIdxFiles: Map<number, Buffer>): Map<string, ArrayBuffer> {
  const out = new Map<string, ArrayBuffer>();
  out.set('main_file_cache.dat2', toArrayBuffer(newDat2));
  for (const [indexId, buf] of newIdxFiles.entries()) {
    out.set(idxFileFor(indexId), toArrayBuffer(buf));
  }
  return out;
}

async function validateAgainstTrimmed(
  upstreamFiles: Map<string, ArrayBuffer>,
  trimmedFiles: Map<string, ArrayBuffer>,
  revision: number,
  xteas: Map<number, number[]>,
  requiredNonEmpty: Set<string>,
  keptFiles: KeptFiles,
): Promise<void> {
  const baseStore = MemoryStore.fromFiles(trimmedFiles, INDICES_TO_LOAD);
  const verifyStore = new TracingStore(baseStore);
  await traceScenarios(verifyStore, revision, xteas);

  // For every archive that returned non-empty data from the upstream cache, the
  // trimmed cache must also serve it. A sparse-hole read here means the trim
  // dropped data that production needs - hard fail.
  const dropped: string[] = [];
  for (const { indexId, archiveId } of verifyStore.getMissingArchives()) {
    const key = `${indexId}:${archiveId}`;
    if (requiredNonEmpty.has(key)) dropped.push(key);
  }
  if (dropped.length > 0) {
    const preview = dropped.slice(0, 20).join(', ');
    const more = dropped.length > 20 ? ` (+${dropped.length - 20} more)` : '';
    throw new Error(
      `[trim-cache] Self-validation FAILED: ${dropped.length} archive(s) the upstream ` +
        `cache served non-empty are sparse holes in the trimmed cache: ${preview}${more}. ` +
        `This means the trimmed cache will fail at runtime. The trace recorded these reads ` +
        `but buildTrimmedFiles did not preserve them - investigate before shipping.`,
    );
  }

  // The replay cannot see a dropped entry: a type loader answers one with a default type.
  const upstream = CacheSystem.fromMap('dat2', upstreamFiles, INDICES_TO_LOAD);
  const trimmed = CacheSystem.fromMap('dat2', trimmedFiles, INDICES_TO_LOAD);
  const lost: string[] = [];
  for (const [key, ids] of keptFiles) {
    const [indexId, archiveId] = key.split(':').map(Number);
    const before = upstream.getIndex(indexId).getArchive(archiveId);
    const after = trimmed.getIndex(indexId).getArchive(archiveId);
    for (const id of ids) {
      const expected = before.getFile(id)?.data;
      if (expected && !Buffer.from(expected).equals(Buffer.from(after.getFile(id)?.data ?? []))) {
        lost.push(`${key}/${id}`);
      }
    }
  }
  if (lost.length > 0) {
    throw new Error(
      `[trim-cache] Self-validation FAILED: ${lost.length} needed config entr(ies) or texture definition(s) ` +
        `differ from upstream or are empty in the trimmed cache: ${lost.slice(0, 20).join(', ')}.`,
    );
  }
}

function printSizeReport(
  fullZipSize: number,
  packSize: number,
  perIndexCounts: Map<number, { traced: number; written: number; total: number }>,
  files: Map<string, ArrayBuffer>,
  trimmedDat2Size: number,
): void {
  const rows = Array.from(perIndexCounts.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([indexId, { traced, written, total }]) => ({
      indexId,
      traced,
      written,
      total,
      coverage: total > 0 ? `${((traced / total) * 100).toFixed(1)}%` : 'n/a',
    }));
  console.log('\n[trim-cache] Per-index trace coverage:');
  console.table(rows);

  const origDat2 = files.get('main_file_cache.dat2')!;
  console.log('\n[trim-cache] Size comparison:');
  console.table([
    {
      artifact: 'disk.zip -> cache.pack',
      original: formatBytes(fullZipSize),
      trimmed: formatBytes(packSize),
      retained: formatRatio(packSize, fullZipSize),
    },
    {
      artifact: 'main_file_cache.dat2 (uncompressed)',
      original: formatBytes(origDat2.byteLength),
      trimmed: formatBytes(trimmedDat2Size),
      retained: formatRatio(trimmedDat2Size, origDat2.byteLength),
    },
  ]);
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch {
    /* expected for items that don't have models, etc. */
  }
}

async function safeAsync<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

function idxFileFor(indexId: number): string {
  return indexId === 255 ? 'main_file_cache.idx255' : `main_file_cache.idx${indexId}`;
}

function readMedium(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 16) | (bytes[offset + 1] << 8) | bytes[offset + 2];
}

function writeMedium(target: Buffer, offset: number, value: number): void {
  target[offset] = (value >> 16) & 0xff;
  target[offset + 1] = (value >> 8) & 0xff;
  target[offset + 2] = value & 0xff;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) >>> 0) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
}

function groupTraceByIndex(trace: TraceEntry[]): Map<number, number[]> {
  const grouped = new Map<number, Set<number>>();
  for (const { indexId, archiveId } of trace) {
    let bucket = grouped.get(indexId);
    if (!bucket) {
      bucket = new Set<number>();
      grouped.set(indexId, bucket);
    }
    bucket.add(archiveId);
  }
  const out = new Map<number, number[]>();
  for (const [indexId, set] of grouped.entries()) {
    out.set(
      indexId,
      Array.from(set).sort((a, b) => a - b),
    );
  }
  return out;
}

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'n/a';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  return `${value.toFixed(2)} ${units[i]}`;
}

function formatRatio(part: number, whole: number): string {
  if (whole <= 0) return 'n/a';
  return `${((part / whole) * 100).toFixed(2)}%`;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
const isEntrypoint = !!invokedPath && fileURLToPath(import.meta.url) === invokedPath;

if (isEntrypoint) {
  main().catch((err) => {
    const message = err instanceof Error ? (err.stack ?? err.message) : String(err);
    console.error('[trim-cache] Failed:', message);
    process.exit(1);
  });
}
