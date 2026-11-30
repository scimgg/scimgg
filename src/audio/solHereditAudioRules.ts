import { type EncounterVisualEvent, isEncounterVisualEvent } from '../core/events/encounterVisual';
import { isCoreEvent } from '../core/events/types';
import { COLOSSEUM_MODIFIER_CONFIRMED_EVENT } from '../encounters/colosseum/waves/waveTable';
import { SOL_BEAM_PREPARED_EVENT } from '../encounters/solHeredit/constants';
import {
  COLOSSEUM_SPOTANIMS,
  SOL_SIZE,
  WARBAND_ARCHER_NPC_ID,
  WARBAND_BERSERKER_NPC_ID,
  WARBAND_SEER_NPC_ID,
} from '../npcs/colosseum/constants';
import { JAGUAR_WARRIOR_NPC_ID } from '../npcs/colosseum/jaguarWarrior';
import { JAVELIN_COLOSSUS_NPC_ID } from '../npcs/colosseum/javelinColossus';
import {
  MANTICORE_NPC_ID,
  MANTICORE_ORB_IMPACTS,
  MANTICORE_ORB_SPOTANIMS,
  MANTICORE_SIZE,
  MANTICORE_THROW_CLIP,
} from '../npcs/colosseum/manticore';
import { SERPENT_SHAMAN_NPC_ID } from '../npcs/colosseum/serpentShaman';
import {
  COLOSSEUM_NPC_DEATH_EVENT,
  COLOSSEUM_NPC_HIT_EVENT,
  isColosseumNpcSoundEvent,
} from '../npcs/colosseum/soundEvents';
import type { Coordinate } from '../types/simulation';
import { pass, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

/**
 * The Fortis Colosseum's server-sent sounds, limited to the ones a capture actually attributes to Sol
 * or a wave enemy.
 *
 * Attribution matters here: the loudest id in both captures (`synth_sound 2524`, 81 plays) fires on
 * all 81 `scythe_of_vitur_attack` ticks and is the PLAYER's weapon, not Sol. Only ids that track a
 * Sol or crystal event are wired below; the rest stay out rather than being guessed at.
 *
 * Sol's own attack sounds are NOT here on purpose. They live in his animation frames, so
 * `FrameSoundTracker` plays them from the cache once the telegraph clip runs — see
 * `frameSoundManifest.ts`.
 */

/**
 * Lightning emission: K:4023 / M:8293 carry 8053 at +30 cycles and 10046 at +90.
 * The later 8253/8213 pair belongs to the beam warning, not the sand strike.
 */
const MOLTEN_SAND: TimedSound[] = [
  { id: 8053, delayCycles: 30, channel: 'sfx' },
  { id: 10046, delayCycles: 90, channel: 'sfx' },
];

/**
 * K:4077: `sound_area 8230` is at each terminal impact tile, not at the crystal.
 * It has no delay, unlike the impact map_anim's delay=39. Keep the two clocks separate.
 */
const BEAM_FIRE_ID = 8230;
const BEAM_FIRE_RANGE = 20;

/**
 * Beam warning, sent three ticks before each charge: 8253 at +75 cycles, and 8213 timed to land on
 * the fire tick (210 normally, 180 for an enraged three-tick charge; K:4029..4218, M:8299..8508).
 */
const BEAM_WARNING_ID = 8253;
const BEAM_WARNING_DELAY_CYCLES = 75;
const BEAM_WARNING_FIRE_ID = 8213;
const CYCLES_PER_TICK = 30;

/*
 * Waves 1-11. Each id below is sent by the server, not a frame sound of the attack's sequences
 * (cache 2772: javelin 10892/10893, shockwave 10903, manticore 10869, shaman 10859, seer 10853, whose
 * own frame sounds FrameSoundTracker plays within their 4-5 tile cache range), so a rule is its only
 * path. The attack sounds are `synth_sound`s, unpositioned: heard anywhere in the arena. Counts are over
 * the wave captures A/B/C (docs/encounters/fortis-colosseum-facts-spec.md); the full inventory is in
 * docs/architecture/audio-sound-ids.md section 7. The jaguar, minotaur, archer and berserker attacks
 * have no server sound that tracks them in A/B/C, only their frame sounds.
 */
/**
 * `synth_sound` with `delay` = the javelin's `endtime` (90), on its throw tick (C:1562): 261 of 370
 * throws. Nothing in the captures tells the silent ones apart; policy: every throw.
 */
const JAVELIN_THROW_ID = 8348;
/**
 * `synth_sound`, no delay, on the artillery's T+3 beside its shadow map_anim (C:1560, 73/73). The
 * shadow cue carries that map_anim's own `delay=30` on top of the tick it is emitted from.
 */
const ARTILLERY_WARNING_ID = 8356;
const ARTILLERY_SHADOW_MAP_ANIM_DELAY_CYCLES = 30;
/** `sound_area range=15`, no delay, on the blast tile with the blast map_anim (C:1563, 72/72). */
const ARTILLERY_BLAST_ID = 8352;
const ARTILLERY_BLAST_RANGE = 15;
/** `synth_sound` with `delay` = the projectile's `endtime`, on every Shockwave cast (C:2414, 63/63). */
const SHOCKWAVE_ID = 5774;
/**
 * `synth_sound`, no delay, on every Manticore throw tick, with its first orb (A:1178; 191/191 throws,
 * none on the second and third orbs' ticks or elsewhere), at box distances 1-10. Unpositioned, so it is
 * heard across the arena; the throw clip's own frame sounds (seq 10869) carry only 5 tiles.
 */
const MANTICORE_THROW_ID = 8382;
/**
 * `synth_sound` with `delay` = the Water Surge's `endtime`, which is also its impact graphic's delay, on
 * every accurate cast (C:1459 delay=80; 185/185) and on none of the 56 inaccurate ones, which have no
 * impact graphic. The cast clip's own frame sound (seq 10859) carries 4 tiles.
 */
const SERPENT_SHAMAN_IMPACT_ID = 8339;
/**
 * `synth_sound`, no delay, with every seer's Fire Blast projectile (C:1645; 27/27, including casts sent
 * without their cast sequence, A:1343, C:1461). The cast clip's own frame sound (seq 10853) carries 4 tiles.
 */
const WARBAND_SEER_CAST_ID = 7961;
const MANTICORE_ORB_IDS: ReadonlySet<number> = new Set(Object.values(MANTICORE_ORB_SPOTANIMS));
/**
 * `synth_sound`, no delay, with the impact graphic of an orb that lands unprotected (3/3: A:1703 magic,
 * C:2018 ranged, B:3179 melee; never with a prayed orb). It plays with the graphic, on its delay.
 */
const MANTICORE_UNPROTECTED_IMPACT_ID = 8370;
const MANTICORE_IMPACT_IDS: ReadonlySet<number> = new Set(Object.values(MANTICORE_ORB_IMPACTS));
/** `synth_sound`, no delay, on the death sequence's tick of every Manticore (26/26, A:1218); no other species. */
const MANTICORE_DEATH_ID = 599;

/**
 * The hit sound the server sends at the hit NPC: a `sound_area` at its footprint centre (on its start-of-
 * tick tile, 371/373 for the javelin), one per NPC per tick, when that tick's first splat on it deals damage (1,199/1,206 over
 * A/B/C; `SolHereditEncounter.onPlayerAttackResolved`). The range is 10 in A and B and 9 in C, the oldest
 * wave capture (its date varp is ~120,000 minutes earlier), so the newer 10 is used. Sol, the minotaurs
 * and the shockwave colossus send id -1 (no sound) and the totems and bees send none, so they stay silent.
 */
const NPC_HIT_SOUNDS: ReadonlyMap<number, number> = new Map([
  // Every human species shares one: shaman A:1015 (240/245), jaguar A:924 (184/190), warband seer A:853.
  ...[
    SERPENT_SHAMAN_NPC_ID,
    JAGUAR_WARRIOR_NPC_ID,
    WARBAND_ARCHER_NPC_ID,
    WARBAND_SEER_NPC_ID,
    WARBAND_BERSERKER_NPC_ID,
  ].map((npcTypeId) => [npcTypeId, 513] as const),
  [MANTICORE_NPC_ID, 600], // A:1173 (500/539 damaging splats, at SW + (1, 1))
  [JAVELIN_COLOSSUS_NPC_ID, 8353], // A:874 (533/567)
]);
const NPC_HIT_RANGE = 10;

/**
 * A Volatility explosion: one `sound_area range=8`, no delay, on the explosion graphic's tile, 7970 for
 * tier I's one-tile blast and 7992 for II and III's two (36/36 over A, M, N and L: A:2662 tier I,
 * A:3575 tier II; Sol's own M:7790 is 7970 and L:8521 7992). The batch's tiles give the radius: its
 * furthest fireblast tile less the footprint's half is it. A blast whose whole outer ring is unwalkable
 * (and so undrawn) would read as tier I.
 */
const VOLATILITY_SMALL_ID = 7970;
const VOLATILITY_LARGE_ID = 7992;
const VOLATILITY_RANGE = 8;
/** The footprint each explosion graphic is drawn for: the gib's NPC (`gibs.ts`), or Sol. */
const VOLATILITY_EXPLOSION_SIZES: ReadonlyMap<number, number> = new Map([
  [COLOSSEUM_SPOTANIMS.volatilityHumanExplosion, 1],
  [COLOSSEUM_SPOTANIMS.volatilityManticoreExplosion, MANTICORE_SIZE],
  [COLOSSEUM_SPOTANIMS.volatilityColossiExplosion, 3],
  [COLOSSEUM_SPOTANIMS.volatilityMinotaurExplosion, 3],
  [COLOSSEUM_SPOTANIMS.finalBossExplosion, SOL_SIZE],
]);

/**
 * Bees!: one set per wave that throws its jars, however many it throws, as `sound_area range=15` at the
 * arena's centre (world 1824, 3104) with the first jar's launch (5/5: A:4979, B:2361, B:2630, B:2975,
 * B:3347).
 */
const BEE_JAR_SOUNDS: TimedSound[] = [
  { id: 8016, delayCycles: 0 },
  { id: 7974, delayCycles: 123 },
  { id: 7983, delayCycles: 143 },
].map((sound) => ({ ...sound, position: [32, 32], range: 15, channel: 'area' as const }));

/** `synth_sound`, no delay, with every Doom splat on the player (56/56 over A, C, K and M; A:3259). */
const DOOM_POINT_ID = 8025;

/**
 * The intermission's accepted Continue: `synth_sound`, no delay, on Tk itself, with Minimus's `del`
 * and the interface close (A:832, B:1857, C:1446, K:3987; 32/32 accepts, none on a refused
 * Continue). The server sends it: the Continue button's ClientScript plays nothing
 * (`[proc,script4932]`), so it sounds on the accepting tick, five ticks before the wave starts.
 */
const MODIFIER_CONFIRMED_ID = 8010;

export const solHereditAudioRules: Record<string, SoundRule> = {
  [COLOSSEUM_MODIFIER_CONFIRMED_EVENT]: { resolve: MODIFIER_CONFIRMED_ID },
  [SOL_BEAM_PREPARED_EVENT]: {
    resolve: (event) => {
      if (event.type !== SOL_BEAM_PREPARED_EVENT) return silent;
      const { fireInTicks } = event;
      return typeof fireInTicks === 'number' && Number.isInteger(fireInTicks) && fireInTicks > 0
        ? play([
            { id: BEAM_WARNING_ID, delayCycles: BEAM_WARNING_DELAY_CYCLES, channel: 'sfx' },
            { id: BEAM_WARNING_FIRE_ID, delayCycles: fireInTicks * CYCLES_PER_TICK, channel: 'sfx' },
          ])
        : silent;
    },
    preloadIds: [BEAM_WARNING_ID, BEAM_WARNING_FIRE_ID],
  },
  encounter_visual: {
    resolve: (event) => {
      if (!isEncounterVisualEvent(event)) return silent;
      const sounds: TimedSound[] = [];

      // One sand burst plays one pair of sounds, however many tiles it lit.
      if (event.graphics.some((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.sunfireLightning)) {
        sounds.push(...MOLTEN_SAND);
      }

      const impacts = event.graphics.filter((cue) => cue.spotAnimId === COLOSSEUM_SPOTANIMS.crystalImpact);
      // Each beam publishes one terminal impact. Intersecting beams remain distinct sounds.
      for (const cue of impacts) {
        if (cue.target.kind !== 'tile') continue;
        sounds.push({
          id: BEAM_FIRE_ID,
          position: [...cue.target.position],
          range: BEAM_FIRE_RANGE,
          channel: 'area',
        });
      }

      for (const cue of event.graphics) {
        // These two are drawn on the player, not a tile.
        if (cue.spotAnimId === COLOSSEUM_SPOTANIMS.shamanImpact) {
          sounds.push({ id: SERPENT_SHAMAN_IMPACT_ID, delayCycles: cue.delayCycles, channel: 'sfx' });
        } else if (MANTICORE_IMPACT_IDS.has(cue.spotAnimId)) {
          sounds.push({ id: MANTICORE_UNPROTECTED_IMPACT_ID, delayCycles: cue.delayCycles, channel: 'sfx' });
        }
        if (cue.target.kind !== 'tile') continue;
        const explosionSize = VOLATILITY_EXPLOSION_SIZES.get(cue.spotAnimId);
        if (explosionSize !== undefined) {
          sounds.push({
            id:
              volatilityRadius(event, cue.target.position, explosionSize) >= 2
                ? VOLATILITY_LARGE_ID
                : VOLATILITY_SMALL_ID,
            position: [...cue.target.position],
            range: VOLATILITY_RANGE,
            channel: 'area',
          });
        }
        if (cue.spotAnimId === COLOSSEUM_SPOTANIMS.javelinArtilleryShadow) {
          const delayCycles = Math.max(0, cue.delayCycles - ARTILLERY_SHADOW_MAP_ANIM_DELAY_CYCLES);
          sounds.push({ id: ARTILLERY_WARNING_ID, delayCycles, channel: 'sfx' });
        } else if (cue.spotAnimId === COLOSSEUM_SPOTANIMS.javelinArtilleryBlast) {
          sounds.push({
            id: ARTILLERY_BLAST_ID,
            position: [...cue.target.position],
            range: ARTILLERY_BLAST_RANGE,
            channel: 'area',
          });
        }
      }
      // Only the throw's own batch carries its clip; the later orbs' batches carry none.
      const manticoreThrow = event.animations.some((cue) => cue.clipId === MANTICORE_THROW_CLIP);
      if (event.projectiles.some((projectile) => projectile.spotAnimId === COLOSSEUM_SPOTANIMS.beeJarTravel)) {
        sounds.push(...BEE_JAR_SOUNDS);
      }
      for (const projectile of event.projectiles) {
        if (projectile.spotAnimId === COLOSSEUM_SPOTANIMS.javelinSpearhead) {
          sounds.push({ id: JAVELIN_THROW_ID, delayCycles: projectile.endDelayCycles, channel: 'sfx' });
        } else if (projectile.spotAnimId === COLOSSEUM_SPOTANIMS.shockwaveProjectile) {
          sounds.push({ id: SHOCKWAVE_ID, delayCycles: projectile.endDelayCycles, channel: 'sfx' });
        } else if (projectile.spotAnimId === COLOSSEUM_SPOTANIMS.warbandFireblast) {
          sounds.push({ id: WARBAND_SEER_CAST_ID, channel: 'sfx' });
        } else if (manticoreThrow && MANTICORE_ORB_IDS.has(projectile.spotAnimId)) {
          sounds.push({ id: MANTICORE_THROW_ID, channel: 'sfx' });
        }
      }
      return sounds.length > 0 ? play(sounds) : silent;
    },
    preloadIds: [
      ...MOLTEN_SAND.map((sound) => sound.id),
      BEAM_FIRE_ID,
      JAVELIN_THROW_ID,
      ARTILLERY_WARNING_ID,
      ARTILLERY_BLAST_ID,
      SHOCKWAVE_ID,
      MANTICORE_THROW_ID,
      SERPENT_SHAMAN_IMPACT_ID,
      WARBAND_SEER_CAST_ID,
      MANTICORE_UNPROTECTED_IMPACT_ID,
      VOLATILITY_SMALL_ID,
      VOLATILITY_LARGE_ID,
      ...BEE_JAR_SOUNDS.map((sound) => sound.id),
    ],
  },
  [COLOSSEUM_NPC_HIT_EVENT]: {
    resolve: (event) => {
      if (!isColosseumNpcSoundEvent(event, COLOSSEUM_NPC_HIT_EVENT)) return silent;
      const id = NPC_HIT_SOUNDS.get(event.npcTypeId);
      return id === undefined ? silent : play({ id, position: event.position, range: NPC_HIT_RANGE, channel: 'area' });
    },
    preloadIds: [...new Set(NPC_HIT_SOUNDS.values())],
  },
  [COLOSSEUM_NPC_DEATH_EVENT]: {
    resolve: (event) =>
      isColosseumNpcSoundEvent(event, COLOSSEUM_NPC_DEATH_EVENT) && event.npcTypeId === MANTICORE_NPC_ID
        ? play({ id: MANTICORE_DEATH_ID, channel: 'sfx' })
        : silent,
    preloadIds: [MANTICORE_DEATH_ID],
  },
  // Before the core rule, which plays the player's own block and damage sounds and nothing for Doom.
  hitsplat_spawned: {
    resolve: (event) =>
      isCoreEvent(event, 'hitsplat_spawned') && event.targetId === 'player' && event.hitsplatType === 'doom'
        ? play({ id: DOOM_POINT_ID, channel: 'sfx' })
        : pass,
    preloadIds: [DOOM_POINT_ID],
  },
};

/** How far a Volatility blast reaches past the footprint, read off the batch's fireblast tiles. */
function volatilityRadius(event: EncounterVisualEvent, centre: Readonly<Coordinate>, size: number): number {
  let furthest = 0;
  for (const cue of event.graphics) {
    if (cue.spotAnimId !== COLOSSEUM_SPOTANIMS.fireblastImpact || cue.target.kind !== 'tile') continue;
    const [x, y] = cue.target.position;
    furthest = Math.max(furthest, Math.abs(x - centre[0]), Math.abs(y - centre[1]));
  }
  return furthest - Math.floor(size / 2);
}
