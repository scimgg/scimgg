import { afterEach, describe, expect, it, vi } from 'vitest';
import { ENCOUNTER_CATALOG, encounterReplayVersion } from '../../encounters/catalog';
import { createSimulationEngineForNewRun } from '../../encounters/simulationEngineFactory';
import { createEmptyCombatSupplies } from '../../types/encounterLoadout';
import { createEmptyInventory } from '../../types/inventory';
import { createDefaultStats } from '../../types/playerState';
import {
  ENGINE_RUN_BOOTSTRAP_VERSION,
  type EngineRunBootstrap,
  type EngineRunConfig,
  parseEngineRunBootstrap,
  resolveRunBootstrap,
} from '../engineRunConfig';

/** A test-only bump: the named base kind reads one epoch past the catalog's. */
const bumpedEpoch = vi.hoisted(() => ({ kind: null as string | null }));
vi.mock('../../encounters/catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../encounters/catalog')>();
  return {
    ...actual,
    encounterReplayVersion: (kind: string) => {
      const version = actual.encounterReplayVersion(kind);
      return version !== null && actual.baseEncounterKind(kind) === bumpedEpoch.kind ? version + 1 : version;
    },
  };
});
afterEach(() => {
  bumpedEpoch.kind = null;
});

/**
 * Everything the parser lets through is fed to a live engine, so the rejections below are the
 * boundary.
 */
function validRunConfig(): EngineRunConfig {
  return createSimulationEngineForNewRun({
    encounterConfig: { kind: 'yama_p3', mechanics: { infiniteHealth: true } },
    enableIntro: false,
    stats: createDefaultStats(),
    inventory: createEmptyInventory(),
    equipment: {},
    combatSupplies: createEmptyCombatSupplies(),
    attackStylePerCategory: {},
    combatSeed: 0x1234abcd,
  }).getRunConfig();
}

describe('parseEngineRunBootstrap', () => {
  it('keeps serialized fields separate when accepting opaque constructor options', () => {
    const runConfig = validRunConfig();
    if (!runConfig.bootstrap) throw new TypeError('Expected a bootstrap');
    const bootstrap = {
      ...runConfig.bootstrap,
      encounterConfig: { unused: { opaque: true } },
    };

    const parsed = parseEngineRunBootstrap(bootstrap);

    expect(parsed?.version).toBe(ENGINE_RUN_BOOTSTRAP_VERSION);
    expect(parsed?.encounterConfig).toEqual({ unused: { opaque: true } });
    expect(parsed?.mechanicsConfig).toMatchObject({ infiniteHealth: true });
    expect(parsed).not.toHaveProperty('encounter');
    expect(parsed).not.toHaveProperty('encounterConfig.kind');
    expect(runConfig.encounter).toMatchObject({ kind: 'yama_p3', seeds: expect.any(Object) });
  });

  it('accepts a bootstrap the engine just produced', () => {
    const bootstrap = validRunConfig().bootstrap;

    expect(parseEngineRunBootstrap(bootstrap)).not.toBeNull();
  });

  it('rejects a missing bootstrap', () => {
    expect(parseEngineRunBootstrap(undefined)).toBeNull();
    expect(parseEngineRunBootstrap(null)).toBeNull();
  });

  it.each([15, ENGINE_RUN_BOOTSTRAP_VERSION + 1])('rejects a bootstrap written by engine version %i', (version) => {
    // Given: a recording whose fields no longer mean what this engine expects. Its frames still
    // play back; re-simulating the prefix would reproduce a different fight.
    const bootstrap = { ...validRunConfig().bootstrap, version };

    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });

  it('rejects a version-11 bootstrap, which a retired `zuk` recording carries', () => {
    const bootstrap = { ...validRunConfig().bootstrap, version: 11 };

    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });

  it('rejects a bootstrap missing a required field', () => {
    const bootstrap = { ...validRunConfig().bootstrap };
    delete (bootstrap as Record<string, unknown>).combatSeed;

    // Then: without the seed the prefix cannot be replayed, so this must not reconstruct at all.
    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });

  it.each([
    ['missing', undefined],
    ['zero', 0],
    ['negative', -1],
    ['fractional', 1.5],
    ['a string', '1'],
  ])('rejects a current-version bootstrap whose encounterVersion is %s', (_label, encounterVersion) => {
    // Given: a bootstrap that names this engine's epoch but not its encounter's. Nothing is
    // defaulted: the encounter epoch is what tells one fight's recordings from its older ones.
    const bootstrap: Record<string, unknown> = { ...validRunConfig().bootstrap, encounterVersion };
    if (encounterVersion === undefined) delete bootstrap.encounterVersion;

    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });

  it('rejects a version-16 bootstrap even with an encounterVersion, which no version-16 engine wrote', () => {
    const bootstrap = { ...validRunConfig().bootstrap, version: 16, encounterVersion: 1 };

    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });

  it('rejects a non-integer combat seed', () => {
    // Given: a hand-edited link. A NaN seed would poison every roll of the resumed fight.
    const bootstrap = { ...validRunConfig().bootstrap, combatSeed: 'nope' };

    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });

  it('rejects a malformed start position', () => {
    const bootstrap = { ...validRunConfig().bootstrap, startPosition: [1] };

    expect(parseEngineRunBootstrap(bootstrap)).toBeNull();
  });
});

describe('resolveRunBootstrap', () => {
  it('returns null for a run config without a bootstrap', () => {
    const withoutBootstrap: EngineRunConfig = {
      completionOwnership: 'encounter-owned',
      encounter: { kind: 'yama_p3', seeds: {} },
    };

    expect(resolveRunBootstrap(withoutBootstrap)).toBeNull();
  });

  it('returns null when there is no run config at all', () => {
    expect(resolveRunBootstrap(null)).toBeNull();
  });

  it('returns the bootstrap for a current recording', () => {
    expect(resolveRunBootstrap(validRunConfig())).not.toBeNull();
  });

  // Version 16 included: recoil rings (#9) changed shared combat without a bump, so a version-16
  // recording may predate or follow them.
  it.each([11, 14, 15, 16])('offers no takeover for a version %i bootstrap', (version) => {
    // As those engines wrote it: no encounter epoch.
    const runConfig = validRunConfig();
    const { encounterVersion: _encounterVersion, ...legacy } = currentBootstrap(runConfig);
    expect(resolveRunBootstrap({ ...runConfig, bootstrap: { ...legacy, version } })).toBeNull();
    expect(resolveRunBootstrap(runConfig)).not.toBeNull();
  });

  it('writes the current engine epoch with the base encounter epoch', () => {
    const bootstrap = currentBootstrap(validRunConfig());

    expect(bootstrap.version).toBe(ENGINE_RUN_BOOTSTRAP_VERSION);
    expect(bootstrap.encounterVersion).toBe(encounterReplayVersion('yama_p3'));
  });

  it.each(
    ENCOUNTER_CATALOG.flatMap((entry) =>
      [entry.kind, ...entry.variantKinds].map((kind) => [kind, entry.kind, entry.replayVersion] as const),
    ),
  )('records %s under the epoch of its base encounter %s', (kind, _base, replayVersion) => {
    expect(encounterReplayVersion(kind)).toBe(replayVersion);
    const runConfig = recordedAs(kind);
    expect(resolveRunBootstrap(runConfig)).not.toBeNull();
    // Any other epoch of the same fight is a different fight.
    const bumped = { ...runConfig, bootstrap: { ...currentBootstrap(runConfig), encounterVersion: replayVersion + 1 } };
    expect(resolveRunBootstrap(bumped)).toBeNull();
  });

  it('refuses a recording from another epoch of its encounter', () => {
    // Given: the same run written before its encounter's epoch was bumped (or after, by a newer build).
    const runConfig = validRunConfig();
    const current = currentBootstrap(runConfig);
    const other = { ...current, encounterVersion: currentEncounterVersion(current) + 1 };

    expect(resolveRunBootstrap({ ...runConfig, bootstrap: other })).toBeNull();
    expect(resolveRunBootstrap(runConfig)).toEqual(runConfig.bootstrap);
  });

  it('refuses a recording from another engine epoch whatever its encounter epoch', () => {
    const runConfig = validRunConfig();
    const current = currentBootstrap(runConfig);

    expect(
      resolveRunBootstrap({ ...runConfig, bootstrap: { ...current, version: ENGINE_RUN_BOOTSTRAP_VERSION + 1 } }),
    ).toBeNull();
  });

  it.each([
    'zuk',
    'duke_practice',
    'not_an_encounter',
  ])('refuses a recording of the retired or unknown kind %s', (kind) => {
    // Then: a retired kind is never resolved to the encounter that now owns it.
    const runConfig = validRunConfig();

    expect(resolveRunBootstrap({ ...runConfig, encounter: { kind, seeds: {} } })).toBeNull();
  });

  it('refuses a recording without an encounter', () => {
    const { encounter: _encounter, ...encounterless } = validRunConfig();

    expect(resolveRunBootstrap(encounterless as EngineRunConfig)).toBeNull();
  });

  it('refuses only the bumped encounter, its variants with it, when one encounter epoch moves on', () => {
    // Given: recordings made at Yama's and the lobby's current epochs; then Yama's epoch is bumped.
    const yama = recordedAs('yama_p3');
    const contract = recordedAs('yama_p3_divine');
    const lobby = recordedAs('lobby');
    const yamaEpoch = currentEncounterVersion(currentBootstrap(yama));
    bumpedEpoch.kind = 'yama_p3';

    // Then: Yama's and its contracts' recordings lose takeover, the lobby's keep it, and new Yama
    // recordings are written at the next epoch.
    expect(resolveRunBootstrap(yama)).toBeNull();
    expect(resolveRunBootstrap(contract)).toBeNull();
    expect(resolveRunBootstrap(lobby)).not.toBeNull();
    const rerecorded = validRunConfig();
    expect(rerecorded.bootstrap?.encounterVersion).toBe(yamaEpoch + 1);
    expect(resolveRunBootstrap(rerecorded)).not.toBeNull();
  });
});

function currentBootstrap(runConfig: EngineRunConfig): EngineRunBootstrap {
  if (!runConfig.bootstrap) throw new TypeError('Expected a bootstrap');
  return runConfig.bootstrap;
}

function currentEncounterVersion(bootstrap: EngineRunBootstrap): number {
  if (bootstrap.encounterVersion === undefined) throw new TypeError('Expected an encounter epoch');
  return bootstrap.encounterVersion;
}

/**
 * A current recording of `kind`, stamped with that kind's own epoch: the opening is Yama's, but
 * nothing here may assume another encounter shares Yama's epoch.
 */
function recordedAs(kind: string): EngineRunConfig {
  const encounterVersion = encounterReplayVersion(kind);
  if (encounterVersion === null) throw new TypeError(`${kind} has no replay epoch`);
  const runConfig = validRunConfig();
  return {
    ...runConfig,
    encounter: { kind, seeds: {} },
    bootstrap: { ...currentBootstrap(runConfig), encounterVersion },
  };
}
