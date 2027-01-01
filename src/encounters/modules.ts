/**
 * The simulation-side encounter manifest: one entry per encounter, listing everything the
 * SIMULATION needs to know about it.
 *
 * This manifest reaches node-environment consumers — engine tests and anything importing the
 * composition root ({@link ./registry}) — so it must stay free of render and UI imports: one
 * scene-builder import here would pull picogl, which needs a browser global, into all of them.
 *
 * Everything presentational therefore lives outside it. Register the simulation here. Register its
 * render config by base kind in {@link ./renderConfigs}. Add a {@link ./presentationModules} row
 * only for picker art, camera settings, event-audio rules or a custom scene; that manifest expands
 * its variant kinds from the list here.
 *
 * Identity (kind, parent/variant, slug, availability) lives in {@link ./catalog}, and
 * `encounterModules.test.ts` pins this manifest, the presentation manifest, the SEO slugs, and
 * the lobby metadata to it — withholding or shipping an encounter is the catalog flag plus the
 * manifest entries those tests demand, not a hand-walk of four registries.
 */
import { z } from 'zod';
import type { EncounterCommand } from '../core/encounters/commands';
import type { EncounterDescriptor } from '../core/encounters/encounterFactory';
import type { BossHpPreset, Encounter, EncounterControls, MechanicsToggleInfo } from '../core/encounters/types';
import type { OptionChoices, PartnerSupport } from '../core/partners/partner';
import { COLOSSEUM_DEFAULT_PRESETS, SOTETSEG_START_PRESETS } from '../data/playerPresets';
import type { Coordinate, MechanicsConfig } from '../types/simulation';
import { BandosEncounter, parseBandosOptions } from './bandos/BandosEncounter';
import {
  BANDOS_COLLISION_SEED,
  BANDOS_LOC_INTERACTIONS,
  BANDOS_MAP_LEVEL,
  BANDOS_MAP_SQUARE,
  BANDOS_PLAYER_START,
} from './bandos/constants';
import { buildBandosControls } from './bandos/controls';
import {
  BANDOS_KIND,
  DOOM_KIND,
  DUKE_KIND,
  LEGACY_DUKE_KIND,
  LEVIATHAN_KIND,
  VARDORVIS_KIND,
  WARDENS_KIND,
  WHISPERER_KIND,
} from './catalog';
import { colosseumDefaultModifiers } from './colosseum/modifiers/defaults';
import { SOL_WAVE } from './colosseum/waves/waveTable';
import { doomArrivalTile } from './doom/arena';
import { DOOM_MAP_SQUARE } from './doom/constants';
import { buildDoomControls, DOOM_DESCRIPTION } from './doom/controls';
import { DoomEncounter } from './doom/DoomEncounter';
import { START_TILE as DUKE_START } from './duke/arena';
import { DUKE_MAP_SQUARE } from './duke/constants';
import { DUKE_CONTROLS } from './duke/controls';
import { DukeEncounter } from './duke/DukeEncounter';
import { OLM_LOC_INTERACTIONS, OLM_MAP_SQUARE, OLM_PLAYER_START } from './greatOlm/constants';
import { buildGreatOlmControls, greatOlmOpensAtBarrier } from './greatOlm/controls';
import { GreatOlmEncounter } from './greatOlm/GreatOlmEncounter';
import { olmPartners } from './greatOlm/partners';
import { olmPartnerStart } from './greatOlm/players';
import { INFERNO_LANDING_TILE, INFERNO_MAP_SQUARE, INFERNO_MAP_SQUARE_OFFSETS, ZUK_WAVE } from './inferno/constants';
import { buildInfernoControls, INFERNO_START_WAVE_KEY, resolveInfernoRunSetup } from './inferno/controls';
import { InfernoEncounter } from './inferno/InfernoEncounter';
import { INFERNO_PILLAR_COLLISION_LOCS } from './inferno/pillars';
import { START_TILE as LEVIATHAN_START } from './leviathan/arena';
import { LEVIATHAN_MAP_SQUARE } from './leviathan/constants';
import { LEVIATHAN_CONTROLS } from './leviathan/controls';
import { LeviathanEncounter } from './leviathan/LeviathanEncounter';
import { LOBBY_ARRIVAL_TILE, LobbyEncounter } from './lobby/LobbyEncounter';
import { effectiveRaidScale } from './raidScale';
import { LEGACY_SLUG_TO_KIND } from './slugs';
import { SOL_MAP_SQUARE, SOL_PLAYER_START } from './solHeredit/constants';
import {
  buildSolHereditControls,
  COLOSSEUM_SET_FOLLOWS_SETUP,
  COLOSSEUM_START_WAVE_KEY,
  planColosseumOpening,
  resolveColosseumStartWave,
} from './solHeredit/controls';
import { SOL_HEREDIT_MODIFIERS, SOL_HEREDIT_SETUP_NOTES } from './solHeredit/modifiers';
import { SolHereditEncounter } from './solHeredit/SolHereditEncounter';
import {
  SOTETSEG_KIND,
  SOTETSEG_LOC_INTERACTIONS,
  SOTETSEG_MAP_SQUARE,
  SOTETSEG_MAP_SQUARE_OFFSETS,
  SOTETSEG_PLAYER_START,
  SOTETSEG_RUNNER_START,
} from './sotetseg/constants';
import { readSotetsegStart, SOTETSEG_CONTROLS, SOTETSEG_START_KEY, sotetsegOpeningLabel } from './sotetseg/controls';
import { sotetsegPartners } from './sotetseg/partner';
import { sotetsegMelee } from './sotetseg/partner/melee';
import { sotetsegPartnerStart } from './sotetseg/players';
import { SotetsegEncounter } from './sotetseg/SotetsegEncounter';
import { BESIDE_BOSS_TILE as VARDORVIS_START } from './vardorvis/arena';
import { VARDORVIS_MAP_SQUARE } from './vardorvis/constants';
import { VARDORVIS_CONTROLS } from './vardorvis/controls';
import { VardorvisEncounter } from './vardorvis/VardorvisEncounter';
import { VERZIK_MAP_SQUARE, VERZIK_PLAYER_START } from './verzik/constants';
import { verzikPartners } from './verzik/partner';
import {
  readVerzikStart,
  VERZIK_CONTROLS,
  VERZIK_START_KEY,
  VerzikEncounter,
  verzikOpeningLabel,
  verzikPartnerStart,
} from './verzik/VerzikEncounter';
import { WARDENS_MAP_LEVEL, WARDENS_MAP_SQUARE, WARDENS_PLAYER_START } from './wardens/constants';
import { WARDENS_CONTROLS, wardensOpeningLabel } from './wardens/controls';
import { WardensEncounter } from './wardens/WardensEncounter';
import { WHISPERER_MAP_SQUARE, START_TILE as WHISPERER_START } from './whisperer/constants';
import { WHISPERER_CONTROLS } from './whisperer/controls';
import { WHISPERER_SETUP_NOTES } from './whisperer/fragment';
import { WhispererEncounter } from './whisperer/WhispererEncounter';
import { XARPUS_KIND, XARPUS_MAP_LEVEL, XARPUS_MAP_SQUARE, XARPUS_PLAYER_START } from './xarpus/constants';
import { readXarpusStart, XARPUS_CONTROLS, XARPUS_START_KEY, xarpusPhaseInfo } from './xarpus/controls';
import { xarpusPartners } from './xarpus/partner';
import { xarpusPartnerStart } from './xarpus/players';
import { XarpusEncounter } from './xarpus/XarpusEncounter';
import {
  BLOODIED_BLOWS_CONFIG,
  DIVINE_SEVERANCE_CONFIG,
  FORFEIT_BREATH_CONFIG,
  GLYPHIC_ATTENUATION_CONFIG,
  SENSORY_CLOUDING_CONFIG,
} from './yamaP3/contractConfig';
import { YAMA_CONTRACTS } from './yamaP3/contracts';
import { buildYamaControls } from './yamaP3/controls';
import { yamaPartners } from './yamaP3/partner';
import { YAMA_PARTNER_START } from './yamaP3/players';
import { YamaEncounter } from './yamaP3/YamaEncounter';
import { ZUK_EXCLUDED_STATIC_LOC_IDS } from './zuk/constants';
import { ZULRAH_MAP_SQUARE, ZULRAH_MAP_SQUARE_OFFSETS } from './zulrah/constants';
import { buildZulrahControls } from './zulrah/controls';
import { ZULRAH_PLAYER_START, ZulrahEncounter } from './zulrah/ZulrahEncounter';

export interface EncounterCoreModule {
  readonly kind: string;
  readonly factory: (config?: Record<string, unknown>) => Encounter;
  readonly descriptor: EncounterDescriptor;
  /**
   * Extra encounter kinds built from the same class with a different config (Yama's contracts).
   *
   * They get their own factory but deliberately NO descriptor of their own: a variant is
   * selected through its parent, so `getDescriptor(variantKind)` stays undefined while
   * `getDescriptorForKind(variantKind)` resolves to the parent.
   *
   * Both registries derive their variant kinds from this map, so REGISTRATION happens in one
   * place — but the kind string itself also appears in the encounter's `variants` list
   * (`YAMA_CONTRACTS`), which is what the picker reads. `encounterModules.test.ts` pins the
   * two against each other.
   */
  readonly variantFactories?: Readonly<Record<string, () => Encounter>>;
  /** Play the encounter's intro animation when entering it. Defaults to false. */
  readonly enableIntro?: boolean;
  /**
   * Static control surface the UI renders without instantiating a fight. The Infinite Health,
   * Infinite Boss Health, Infinite Prayer, Infinite Special Attack and Infinite Run Energy aids are appended by
   * {@link encounterControlsForKind}; listing one here again renders it twice.
   */
  readonly controls: EncounterControls;
  /** Per-variant control surfaces; a variant kind absent here inherits {@link controls}. */
  readonly variantControls?: Readonly<Record<string, EncounterControls>>;
  /**
   * Where entering one of this kind's retired kinds (catalog `retiredKinds`) starts: the run setup it
   * stands for, saved over the player's own as a pick in the setup would be. `zuk` is wave 69.
   */
  readonly retiredEntries?: Readonly<Record<string, Readonly<Partial<MechanicsConfig>>>>;
  /**
   * Where entering through one of this kind's former slugs (catalog `legacySlugs`) starts, saved the
   * way a {@link retiredEntries} setup is. `/sol-heredit` is a direct Sol start, wave 12.
   */
  readonly legacySlugEntries?: Readonly<Record<string, Readonly<Partial<MechanicsConfig>>>>;
  /**
   * Opts run setups into walking to their start tile during the fight-start countdown.
   * Encounters without this hook, or whose hook returns false, keep their opening position.
   */
  readonly countdownMovement?: (mechanics: Readonly<Partial<MechanicsConfig>>) => boolean;
  /**
   * Whether a fresh run of this setup (an entry, Restart fight, Ctrl+R, a practice restart) counts
   * down before its first tick, where the fight-start countdown setting is on. Defaults to true. A
   * run that opens on a choice the player must make before anything happens is started by that
   * choice, so it opts out. A scripted opening may also supply a lead-in on a same-scene restart.
   * Restored boundaries (a replay takeover) count down regardless.
   */
  readonly fightStartCountdown?: (mechanics: Readonly<Partial<MechanicsConfig>>, start: 'entry' | 'restart') => boolean;
  /**
   * Whether this Practice command replaces the fight with a new opening (a phase jump), which then
   * counts down from the tick it runs on as a fresh start does, where the fight-start countdown runs.
   * Defaults to false: the other commands are aids within the running fight. The phase chips
   * (`EncounterControls.bossHpPresets`) all count down, with nothing to opt in to.
   */
  readonly practiceJumpCountdown?: (command: EncounterCommand) => boolean;
  /**
   * The opening a fresh run (from its setup) or a practice jump (from its command) leads into, which
   * the arrival card shows as its subtitle and the countdown after the encounter's name, as in
   * "Verzik Vitur · Phase 3 · Webs". Null, or absent, names none. A phase chip is named by its own
   * label, without asking this.
   */
  readonly openingLabel?: (opening: ModuleNamedOpening) => string | null;
  /**
   * The simulated partners {@link kind} can be played with; its variants have none. The catalog row needs a
   * `partnerReplayVersion` and the encounter a `maxPartners` to match. Read it through
   * {@link partnersForKind}.
   */
  readonly partners?: EncounterPartners;
}

/** An encounter's simulated partners, as its module registers them. */
export interface EncounterPartners {
  readonly support: PartnerSupport;
  /**
   * Where the partner in `slot` (1 to `support.maxPartners`) stands when a run with `mechanics` opens. Only the
   * run's setup may move it (`PartnerSetup.startTile`).
   */
  readonly startTile: (slot: number, mechanics: Readonly<Partial<MechanicsConfig>>) => Readonly<Coordinate>;
  /** Who is in the setup until the player changes it. Absent, nobody. */
  readonly defaults?: readonly {
    readonly slot: number;
    readonly roleId: string;
    readonly options?: OptionChoices;
  }[];
}

/** The openings an encounter names itself ({@link EncounterCoreModule.openingLabel}). */
type ModuleNamedOpening =
  | { readonly mechanics: Readonly<Partial<MechanicsConfig>> }
  | { readonly command: EncounterCommand };

/** What a run opens on: a fresh run's setup, or the practice jump (a command or a phase chip) that replaced the fight. */
export type EncounterOpening = ModuleNamedOpening | { readonly preset: Pick<BossHpPreset, 'hp' | 'phase'> };

/**
 * Options are refused, not ignored the way Yama's factory ignores them: a recorded run whose
 * bootstrap carries options was built by an encounter that read them, so rebuilding it here
 * without them would replay a different fight under the recording's name. The run setup is
 * mechanics and the run seed an encounter seed.
 */
function createInfernoEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'inferno' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new InfernoEncounter();
}

function createZulrahEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'zulrah' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new ZulrahEncounter();
}

/**
 * General Graardor reads its own options (`parseBandosOptions`): the respawn lead-in, the
 * sergeants' offset, and the fixture-only pins. Missing or invalid fields default and unknown ones
 * are ignored, as docs/architecture/encounters.md (Determinism and run setup) asks.
 */
function createBandosEncounter(options?: Record<string, unknown>): Encounter {
  return new BandosEncounter(parseBandosOptions(options));
}

/** The Doom's run setup is mechanics and its run seed an encounter seed, so options are refused, as the Inferno's are. */
function createDoomEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'doom' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new DoomEncounter();
}

function createGreatOlmEncounter(options?: Record<string, unknown>): Encounter {
  const unsupported = Object.keys(options ?? {});
  if (unsupported.length > 0) {
    throw new TypeError(`Encounter 'great_olm' accepts no constructor options; got: ${unsupported.join(', ')}`);
  }
  return new GreatOlmEncounter();
}

/**
 * The run's set source (`ColosseumSetSource`): `modifiers`, the player's own set, checked by the
 * encounter for every start wave alike (`validateColosseumModifierSet`; none: every modifier off), or
 * `modifiersFollowSetup`, the start wave's default (`EncounterDescriptor.defaultModifiers`), which the
 * encounter resolves for every opening and which therefore carries no set.
 */
function createSolHereditEncounter(options?: Record<string, unknown>): Encounter {
  const parsed = solOptionsSchema.parse(options ?? {});
  return new SolHereditEncounter(undefined, parsed.modifiers, { modifiersFollowSetup: parsed.modifiersFollowSetup });
}

const solOptionsSchema = z
  .object({
    modifiers: z.record(z.string(), z.union([z.literal(1), z.literal(2), z.literal(3)])).optional(),
    modifiersFollowSetup: z.literal(true).optional(),
  })
  .strict()
  .refine((options) => options.modifiers === undefined || options.modifiersFollowSetup === undefined, {
    message: 'A set that follows the setup carries no modifiers',
  });

export const ENCOUNTER_CORE_MODULES: readonly EncounterCoreModule[] = [
  {
    kind: 'yama_p3',
    factory: () => new YamaEncounter(),
    enableIntro: true,
    descriptor: {
      kind: 'yama_p3',
      displayName: 'Yama - Phase 3',
      description: 'Fight Yama in Phase 3, with or without a contract.',
      mapSquare: { x: 23, y: 157 },
      playerStart: [31, 37],
      loadsMapLocs: true,
      variants: YAMA_CONTRACTS,
      variantLabel: 'Contract',
      collision: { mode: 'auto', seed: [32, 30] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'YAMA DEFEATED',
        accent: 'blood',
      },
    },
    variantFactories: {
      yama_p3_divine: () => new YamaEncounter(DIVINE_SEVERANCE_CONFIG),
      yama_p3_forfeit_breath: () => new YamaEncounter(FORFEIT_BREATH_CONFIG),
      yama_p3_sensory: () => new YamaEncounter(SENSORY_CLOUDING_CONFIG),
      yama_p3_bloodied: () => new YamaEncounter(BLOODIED_BLOWS_CONFIG),
      yama_p3_glyphic: () => new YamaEncounter(GLYPHIC_ATTENUATION_CONFIG),
    },
    controls: buildYamaControls(),
    variantControls: {
      yama_p3_divine: buildYamaControls(DIVINE_SEVERANCE_CONFIG),
      yama_p3_forfeit_breath: buildYamaControls(FORFEIT_BREATH_CONFIG),
      yama_p3_sensory: buildYamaControls(SENSORY_CLOUDING_CONFIG),
      yama_p3_bloodied: buildYamaControls(BLOODIED_BLOWS_CONFIG),
      yama_p3_glyphic: buildYamaControls(GLYPHIC_ATTENUATION_CONFIG),
    },
    partners: {
      support: yamaPartners,
      startTile: () => YAMA_PARTNER_START,
    },
  },
  {
    kind: 'lobby',
    factory: () => new LobbyEncounter(),
    descriptor: {
      kind: 'lobby',
      displayName: 'Lobby',
      description: 'Prifddinas lobby area',
      mapSquare: { x: 25, y: 73 },
      playerStart: [...LOBBY_ARRIVAL_TILE],
      collision: { mode: 'custom' },
    },
    controls: {
      defaultMechanicsConfig: { infiniteHealth: false },
      mechanicsToggles: [],
      debugActions: [],
    },
  },
  {
    kind: 'sol_heredit',
    factory: createSolHereditEncounter,
    descriptor: {
      kind: 'sol_heredit',
      displayName: 'Fortis Colosseum',
      description: 'Start on any wave and choose modifiers as you go, or face Sol Heredit on wave 12.',
      mapSquare: SOL_MAP_SQUARE,
      playerStart: [...SOL_PLAYER_START],
      modifiers: SOL_HEREDIT_MODIFIERS,
      setupNotes: SOL_HEREDIT_SETUP_NOTES,
      // The start wave's suggestion; a direct Sol start (wave 12) keeps Blasphemy III.
      defaultModifiers: (mechanics) => colosseumDefaultModifiers(resolveColosseumStartWave(mechanics)),
      defaultPreset: (mechanics) =>
        resolveColosseumStartWave(mechanics) === SOL_WAVE
          ? COLOSSEUM_DEFAULT_PRESETS.sol
          : COLOSSEUM_DEFAULT_PRESETS.waves,
      loadsMapLocs: true,
      // The open waves arena; Sol's shield warriors close it from his control tick
      // (`SolHereditEncounter.refineArenaConfig`), at once for a direct wave-12 start.
      collision: { mode: 'auto', seed: [...SOL_PLAYER_START] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'SOL HEREDIT DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildSolHereditControls(),
    legacySlugEntries: { 'sol-heredit': { [COLOSSEUM_START_WAVE_KEY]: String(SOL_WAVE) } },
    // A wave start (1-11, or a Retry of any wave, 12 included) opens on its modifier choice, and the
    // player's Continue starts the wave five ticks later; a direct Sol start opens on the fight itself,
    // so it alone counts down. The set has no say in the stage.
    fightStartCountdown: (mechanics) => planColosseumOpening(mechanics, COLOSSEUM_SET_FOLLOWS_SETUP).stage === 'sol',
  },
  {
    kind: 'inferno',
    factory: createInfernoEncounter,
    // Only a run started on wave 1 has an intro, the landing (`InfernoEncounter.getIntroConfig`).
    enableIntro: true,
    descriptor: {
      kind: 'inferno',
      displayName: 'The Inferno',
      description: 'Start on any wave and fight your way to TzKal-Zuk, or go straight to wave 69.',
      mapSquare: INFERNO_MAP_SQUARE,
      mapSquareOffsets: INFERNO_MAP_SQUARE_OFFSETS,
      playerStart: [...INFERNO_LANDING_TILE],
      loadsMapLocs: true,
      // The Rocky supports are packet-added locs: baked in here, opened at runtime as they collapse.
      // The static glyph (north of the arena, outside every wave's reach) is left out, as wave 69
      // replaces it with the moving NPC: the same single loc the scene leaves to its controller.
      collision: {
        mode: 'auto',
        seed: [...INFERNO_LANDING_TILE],
        dynamicLocs: INFERNO_PILLAR_COLLISION_LOCS,
        excludedStaticLocIds: ZUK_EXCLUDED_STATIC_LOC_IDS,
      },
      // The run is won on wave 69.
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'TZKAL-ZUK DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildInfernoControls(),
    retiredEntries: { zuk: { [INFERNO_START_WAVE_KEY]: '69' } },
    // A practice start on waves 2-68 spawns its wave on GO, so the countdown is where the player sets
    // up (behind a pillar, say); wave 1 also gets it after its landing. Wave 69 opens on its fixed
    // start facing Zuk.
    countdownMovement: (mechanics) => resolveInfernoRunSetup(mechanics).startWave !== ZUK_WAVE,
  },
  {
    kind: DUKE_KIND,
    factory: () => new DukeEncounter(),
    descriptor: {
      kind: DUKE_KIND,
      displayName: 'Duke Sucellus',
      description: 'Fight Awakened Duke Sucellus from the start, or skip to vents, bile, orbs or enrage.',
      mapSquare: DUKE_MAP_SQUARE,
      playerStart: [...DUKE_START],
      loadsMapLocs: true,
      collision: { mode: 'custom' },
      credits: { authors: [{ name: 'drgardner43', github: 'drgardner43' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'DUKE SUCELLUS DEFEATED',
        accent: 'gold',
      },
    },
    controls: DUKE_CONTROLS,
    retiredEntries: { [LEGACY_DUKE_KIND]: {} },
  },
  {
    kind: 'zulrah',
    factory: createZulrahEncounter,
    descriptor: {
      kind: 'zulrah',
      displayName: 'Zulrah',
      description: "Choose one of Zulrah's four rotations to repeat, or leave it on Random.",
      mapSquare: ZULRAH_MAP_SQUARE,
      mapSquareOffsets: ZULRAH_MAP_SQUARE_OFFSETS,
      playerStart: [...ZULRAH_PLAYER_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'auto', seed: [...ZULRAH_PLAYER_START] },
      credits: { authors: [{ name: 'Fweshie', github: 'fweshcodr' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'ZULRAH DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildZulrahControls(),
  },
  {
    kind: LEVIATHAN_KIND,
    factory: () => new LeviathanEncounter(),
    descriptor: {
      kind: LEVIATHAN_KIND,
      displayName: 'The Leviathan',
      description: 'Fight the Awakened Leviathan from the start or jump straight to the tornado or enrage.',
      mapSquare: LEVIATHAN_MAP_SQUARE,
      playerStart: [...LEVIATHAN_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'custom' },
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }], thanks: [{ name: 'Pokisal', github: 'Pokisal' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'THE LEVIATHAN DEFEATED',
        accent: 'gold',
      },
    },
    controls: LEVIATHAN_CONTROLS,
  },
  {
    kind: WHISPERER_KIND,
    factory: () => new WhispererEncounter(),
    descriptor: {
      kind: WHISPERER_KIND,
      displayName: 'The Whisperer',
      description: 'Face the Whisperer in Awakened mode: her volleys, all three specials, the bind and the enrage.',
      mapSquare: WHISPERER_MAP_SQUARE,
      playerStart: [...WHISPERER_START],
      setupNotes: WHISPERER_SETUP_NOTES,
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'auto', seed: [...WHISPERER_START] },
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'THE WHISPERER DEFEATED',
        accent: 'gold',
      },
    },
    controls: WHISPERER_CONTROLS,
  },
  {
    kind: VARDORVIS_KIND,
    factory: () => new VardorvisEncounter(),
    descriptor: {
      kind: VARDORVIS_KIND,
      displayName: 'Vardorvis',
      description: 'Fight Awakened Vardorvis from the start, or skip to heads, paired heads or enrage.',
      mapSquare: VARDORVIS_MAP_SQUARE,
      playerStart: [...VARDORVIS_START],
      loadsMapLocs: true,
      collision: { mode: 'custom' },
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }], thanks: [{ name: 'Swelly' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'VARDORVIS DEFEATED',
        accent: 'gold',
      },
    },
    controls: VARDORVIS_CONTROLS,
  },
  {
    kind: 'great_olm',
    factory: createGreatOlmEncounter,
    descriptor: {
      kind: 'great_olm',
      displayName: 'Great Olm',
      description:
        'Fight the Great Olm alone or with simulated partners. Start on any phase and choose which wall he rises from.',
      credits: {
        authors: [
          { name: 'Gorzoid', github: 'Gorzoid' },
          { name: 'Mango', github: 'Mangodrink' },
        ],
        thanks: [
          { name: 'jerm' },
          { name: 'Crecket', github: 'Crecket' },
          { name: 'Ashey' },
          { name: 'Nickje6796', github: 'Nickje6796' },
        ],
      },
      mapSquare: OLM_MAP_SQUARE,
      playerStart: [...OLM_PLAYER_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'custom' },
      locInteractions: OLM_LOC_INTERACTIONS,
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'GREAT OLM DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildGreatOlmControls(),
    // P1 opens safely outside the Mystical Barrier until the player clicks Quick-pass; direct
    // in-room starts (P2/P3/Head and Start 4:1) keep the fight-start countdown.
    fightStartCountdown: (mechanics) => !greatOlmOpensAtBarrier(mechanics),
    partners: { support: olmPartners, startTile: olmPartnerStart },
  },
  {
    kind: BANDOS_KIND,
    factory: createBandosEncounter,
    descriptor: {
      kind: BANDOS_KIND,
      displayName: 'General Graardor',
      description: 'Solo General Graardor with or without his three sergeants. Choose where he spawns.',
      mapSquare: BANDOS_MAP_SQUARE,
      mapLevel: BANDOS_MAP_LEVEL,
      playerStart: [...BANDOS_PLAYER_START],
      loadsMapLocs: true,
      collision: { mode: 'auto', seed: [...BANDOS_COLLISION_SEED] },
      credits: { authors: [{ name: 'Mango', github: 'Mangodrink' }] },
      locInteractions: BANDOS_LOC_INTERACTIONS,
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'GENERAL GRAARDOR DEFEATED',
        accent: 'gold',
      },
    },
    controls: buildBandosControls(),
  },
  {
    kind: 'verzik',
    factory: () => new VerzikEncounter(),
    descriptor: {
      kind: 'verzik',
      displayName: 'Verzik Vitur',
      description: 'Fight Verzik in Normal Mode from Phase 2, Phase 3, webs, or enrage.',
      mapSquare: VERZIK_MAP_SQUARE,
      playerStart: [...VERZIK_PLAYER_START],
      loadsMapLocs: true,
      collision: { mode: 'auto', seed: [...VERZIK_PLAYER_START] },
      isWorkInProgress: true,
      credits: { authors: [{ name: 'drgardner43', github: 'drgardner43' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'VERZIK VITUR DEFEATED',
        accent: 'gold',
      },
    },
    controls: VERZIK_CONTROLS,
    partners: { support: verzikPartners, startTile: verzikPartnerStart },
    // On a same-scene retry, the throne departure already gives the player time to prepare.
    fightStartCountdown: (mechanics, start) =>
      start === 'entry' || readVerzikStart(mechanics[VERZIK_START_KEY]) !== 'phase-two-entry',
    practiceJumpCountdown: (command) => command.encounter === 'verzik' && command.type === 'jump-to-phase',
    openingLabel: (opening) =>
      'command' in opening
        ? opening.command.encounter === 'verzik'
          ? verzikOpeningLabel(opening.command.phase)
          : null
        : verzikOpeningLabel(readVerzikStart(opening.mechanics[VERZIK_START_KEY])),
  },
  {
    kind: WARDENS_KIND,
    factory: () => new WardensEncounter(),
    descriptor: {
      kind: WARDENS_KIND,
      displayName: "Tumeken's Warden",
      description: "Practice the Warden's enrage with 1–9 rows left. Choose your raid level and invocations.",
      mapSquare: WARDENS_MAP_SQUARE,
      mapLevel: WARDENS_MAP_LEVEL,
      playerStart: [...WARDENS_PLAYER_START],
      loadsMapLocs: true,
      isWorkInProgress: true,
      // The floor collapses, and the generic bake cannot see it (`wardensArena`).
      collision: { mode: 'custom' },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: "TUMEKEN'S WARDEN DEFEATED",
        accent: 'gold',
      },
    },
    controls: WARDENS_CONTROLS,
    // Every start opens on a quiet moment of its own, so a retry goes straight back in.
    fightStartCountdown: (_mechanics, start) => start === 'entry',
    openingLabel: (opening) => ('command' in opening ? null : wardensOpeningLabel(opening.mechanics)),
  },
  {
    kind: DOOM_KIND,
    factory: createDoomEncounter,
    descriptor: {
      kind: DOOM_KIND,
      displayName: 'Doom of Mokhaiotl',
      description: DOOM_DESCRIPTION,
      mapSquare: DOOM_MAP_SQUARE,
      playerStart: doomArrivalTile(),
      loadsMapLocs: true,
      isWorkInProgress: true,
      collision: { mode: 'auto', seed: doomArrivalTile() },
      credits: { authors: [{ name: 'Mango', github: 'Mangodrink' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        // The game's own end screen reads "Level 8 Complete!" (recordings).
        narrative: 'LEVEL 8 COMPLETE',
        accent: 'gold',
      },
    },
    controls: buildDoomControls(),
  },
  {
    kind: XARPUS_KIND,
    factory: () => new XarpusEncounter(),
    descriptor: {
      kind: XARPUS_KIND,
      displayName: 'Xarpus',
      description: 'Fight Xarpus in Normal Mode from the poison phase or enrage.',
      mapSquare: XARPUS_MAP_SQUARE,
      mapLevel: XARPUS_MAP_LEVEL,
      playerStart: [...XARPUS_PLAYER_START],
      loadsMapLocs: true,
      collision: { mode: 'auto', seed: [...XARPUS_PLAYER_START] },
      isWorkInProgress: true,
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'XARPUS DEFEATED',
        accent: 'gold',
      },
    },
    controls: XARPUS_CONTROLS,
    practiceJumpCountdown: (command) => command.encounter === 'xarpus',
    partners: { support: xarpusPartners, startTile: xarpusPartnerStart },
    openingLabel: (opening) => {
      if (!('command' in opening)) return xarpusPhaseInfo(readXarpusStart(opening.mechanics[XARPUS_START_KEY])).opening;
      return opening.command.encounter === 'xarpus' ? xarpusPhaseInfo(opening.command.phase).opening : null;
    },
  },
  {
    kind: SOTETSEG_KIND,
    factory: () => new SotetsegEncounter(),
    descriptor: {
      kind: SOTETSEG_KIND,
      displayName: 'Sotetseg',
      description:
        'Fight Sotetseg in Normal Mode from a range or melee start, or open on the first maze as runner or follower.',
      defaultPreset: (mechanics) => SOTETSEG_START_PRESETS[readSotetsegStart(mechanics[SOTETSEG_START_KEY])],
      mapSquare: SOTETSEG_MAP_SQUARE,
      mapSquareOffsets: SOTETSEG_MAP_SQUARE_OFFSETS,
      playerStart: [...SOTETSEG_PLAYER_START],
      loadsMapLocs: true,
      collision: {
        mode: 'auto',
        seed: [...SOTETSEG_PLAYER_START],
        extraSeeds: [SOTETSEG_RUNNER_START],
      },
      locInteractions: SOTETSEG_LOC_INTERACTIONS,
      isWorkInProgress: true,
      credits: { authors: [{ name: 'Crecket', github: 'Crecket' }] },
      victory: {
        eyebrow: 'Triumphant',
        title: 'VICTORY',
        narrative: 'SOTETSEG DEFEATED',
        accent: 'gold',
      },
    },
    controls: SOTETSEG_CONTROLS,
    openingLabel: (opening) => ('command' in opening ? null : sotetsegOpeningLabel(opening.mechanics)),
    partners: {
      support: sotetsegPartners,
      startTile: sotetsegPartnerStart,
      // Spec orders 1/2 and 2/3, which leaves 1/3 for the user.
      defaults: [
        { slot: 1, roleId: sotetsegMelee.id },
        { slot: 2, roleId: sotetsegMelee.id, options: { specOnEntry: false, specAfterSecondMaze: true } },
      ],
    },
  },
];

/** Every kind a module contributes: its base kind followed by its variant kinds. */
export function encounterKindsOf(module: EncounterCoreModule): readonly string[] {
  return [module.kind, ...Object.keys(module.variantFactories ?? {})];
}

const MODULE_BY_KIND: ReadonlyMap<string, EncounterCoreModule> = new Map(
  ENCOUNTER_CORE_MODULES.flatMap((module) => encounterKindsOf(module).map((kind) => [kind, module] as const)),
);

/** The module owning `kind`, whether `kind` is a base encounter or one of its variants. */
export function encounterModuleForKind(kind: string): EncounterCoreModule | undefined {
  return MODULE_BY_KIND.get(kind);
}

/** The simulated partners `kind` can be played with, for the exact kind only: a variant has none of its parent's. */
export function partnersForKind(kind: string): EncounterPartners | undefined {
  const module = encounterModuleForKind(kind);
  return module?.kind === kind ? module.partners : undefined;
}

/**
 * Appended to every kind's own list rather than declared beside the other aids in
 * `GLOBAL_MECHANICS_TOGGLES`: in-fight Practice renders the encounter list raw, and only the setup
 * panel splices the globals around it, so a global aid declared only there would vanish
 * mid-fight. Every encounter gets the infinite cheats through this one path.
 */
const INFINITE_HEALTH_TOGGLE: MechanicsToggleInfo = { key: 'infiniteHealth', label: 'Infinite Health', group: 'aid' };
const INFINITE_BOSS_HEALTH_TOGGLE: MechanicsToggleInfo = {
  key: 'infiniteBossHealth',
  label: 'Infinite Boss Health',
  group: 'aid',
  info: "Your hits land, but the boss's health stays where you set it. Other enemies still die.",
};
const INFINITE_PRAYER_TOGGLE: MechanicsToggleInfo = { key: 'infinitePrayer', label: 'Infinite Prayer', group: 'aid' };
const INFINITE_SPECIAL_ATTACK_TOGGLE: MechanicsToggleInfo = {
  key: 'infiniteSpecialAttack',
  label: 'Infinite Special Attack',
  group: 'aid',
};
const INFINITE_RUN_ENERGY_TOGGLE: MechanicsToggleInfo = {
  key: 'infiniteStamina',
  label: 'Infinite Run Energy',
  group: 'aid',
};

const CONTROLS_BY_KIND: ReadonlyMap<string, EncounterControls> = new Map(
  ENCOUNTER_CORE_MODULES.flatMap((module) =>
    encounterKindsOf(module).map((kind) => {
      const controls = module.variantControls?.[kind] ?? module.controls;
      return [
        kind,
        {
          ...controls,
          mechanicsToggles: [
            ...controls.mechanicsToggles,
            INFINITE_HEALTH_TOGGLE,
            INFINITE_BOSS_HEALTH_TOGGLE,
            INFINITE_PRAYER_TOGGLE,
            INFINITE_SPECIAL_ATTACK_TOGGLE,
            INFINITE_RUN_ENERGY_TOGGLE,
          ],
        },
      ] as const;
    }),
  ),
);

/**
 * The control surface for `kind`: its variant-specific entry, else its base encounter's, with the
 * infinite aids appended. Precomputed because Practice memoizes on the toggle list's identity.
 */
export function encounterControlsForKind(kind: string): EncounterControls | undefined {
  return CONTROLS_BY_KIND.get(kind);
}

/** The scale of a `kind` run that opens on `mechanics` with `players` in it; undefined for one without a raid scale. */
export function raidScaleForKind(
  kind: string,
  mechanics: Readonly<Partial<MechanicsConfig>>,
  players: number,
): number | undefined {
  const maxScale = encounterControlsForKind(kind)?.maxRaidScale;
  return maxScale === undefined ? undefined : effectiveRaidScale(mechanics, players, maxScale);
}

/**
 * Whether entering `kind` plays the encounter's intro animation. Variants inherit their parent's
 * setting, which is how all Yama contracts stay in step with the base fight.
 */
export function encounterEnablesIntro(kind: string): boolean {
  return encounterModuleForKind(kind)?.enableIntro === true;
}

/** Whether a `kind` run with `mechanics` offers countdown start positioning without the setting. */
export function encounterOffersCountdownMovement(kind: string, mechanics: Readonly<Partial<MechanicsConfig>>): boolean {
  return encounterModuleForKind(kind)?.countdownMovement?.(mechanics) === true;
}

/** Whether a fresh `kind` run with `mechanics` counts down before it starts (see `fightStartCountdown`). */
export function encounterCountsDownFightStart(
  kind: string,
  mechanics: Readonly<Partial<MechanicsConfig>>,
  start: 'entry' | 'restart' = 'entry',
): boolean {
  return encounterModuleForKind(kind)?.fightStartCountdown?.(mechanics, start) ?? true;
}

/** The opening a `kind` run leads into, or null: a phase chip's own label, else the module's (see `openingLabel`). */
export function encounterOpeningLabel(kind: string, opening: EncounterOpening): string | null {
  if ('preset' in opening) {
    // Both, since either can be shared: Doom's later phases start on one HP, Olm's Head chips on one phase.
    // Then the phase alone: Practice caps a chip's HP at the bar on screen, which can be his shield's.
    const { hp, phase } = opening.preset;
    const presets = encounterControlsForKind(kind)?.bossHpPresets ?? [];
    const named =
      presets.find((preset) => preset.hp === hp && preset.phase === phase) ??
      presets.find((preset) => phase !== undefined && preset.phase === phase);
    return named?.label ?? null;
  }
  return encounterModuleForKind(kind)?.openingLabel?.(opening) ?? null;
}

/** Whether `command` in a `kind` run is a practice jump that counts down (see `practiceJumpCountdown`). */
export function encounterCountsDownPracticeJump(kind: string, command: EncounterCommand): boolean {
  return encounterModuleForKind(kind)?.practiceJumpCountdown?.(command) === true;
}

/**
 * Where entering `kind` lands: a live kind enters itself; a retired one (`zuk`) enters the kind that
 * owns it with the run setup it stands for (wave 69). Undefined for a kind nothing registers.
 */
export function resolveEncounterEntry(
  kind: string,
): { readonly kind: string; readonly mechanics: Readonly<Partial<MechanicsConfig>> } | undefined {
  const module = encounterModuleForKind(kind);
  if (module) return { kind, mechanics: {} };
  for (const candidate of ENCOUNTER_CORE_MODULES) {
    const mechanics = candidate.retiredEntries?.[kind];
    if (mechanics) return { kind: candidate.kind, mechanics };
  }
  return undefined;
}

/**
 * Where entering through the former slug `slug` lands: the kind it now routes under, with the run
 * setup its module gives it (`/sol-heredit` is wave 12), or none. Undefined for any other slug.
 */
export function resolveLegacySlugEntry(
  slug: string,
): { readonly kind: string; readonly mechanics: Readonly<Partial<MechanicsConfig>> } | undefined {
  const kind = LEGACY_SLUG_TO_KIND.get(slug);
  if (kind === undefined) return undefined;
  return { kind, mechanics: encounterModuleForKind(kind)?.legacySlugEntries?.[slug] ?? {} };
}
