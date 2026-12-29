import type { WhispererAudioCue } from '../encounters/whisperer/audioCues';
import { WHISPERER_AUDIO_EVENT } from '../types/whisperer';
import { coordinateFrom, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

/**
 * The Whisperer's server-played sounds, read off a recorded kill of the regular fight (docs/architecture/audio-sound-ids.md, The Whisperer). Names are RuneLite's gameval `SoundEffectID` (BSD-2-Clause, commit 5d515bc6bc2dc3b1d79629088858ecb48b5a3ae4). The sounds on her clips are frame sounds that `FrameSoundTracker` plays from the cache, so none of them is here.
 */
const CUE_SOUNDS: Record<WhispererAudioCue, readonly TimedSound[]> = {
  // As she rises and throws the player back.
  knockBack: [{ id: 3201 }],
  // DT2_WHISPERER_RANGE_IMPACT_03 and _MAGIC_IMPACT_02, on a shot's impact, blocked or not.
  rangedImpact: [{ id: 7316 }],
  magicImpact: [{ id: 7343 }],
  // DT2_WHISPERER_TENTACLE_SPAWN_04, once a wave.
  tentacleRise: [{ id: 7301 }],
  // DT2_WHISPERER_TENTACLE_ATTACK_WHOOSH_P1_02 and _P2_02, _TENTACLE_SPLASH_06 and _TENTACLE_RIPPLE_CENTRE_SPLASH_02, once a wave.
  tentacleLash: [
    { id: 7369, delayCycles: 2 },
    { id: 7367, delayCycles: 7 },
    { id: 7319, delayCycles: 18 },
    { id: 7364, delayCycles: 21 },
  ],
  // DT2_TENTACLE_CENTRE_SPLASH_SEQ_02, where a wave converges.
  tentacleSplash: [{ id: 7321, delayCycles: 21, range: 5 }],
  // DT2_WHISPERER_WATER_SPLASH_PLAYER_IMPACT_05, on a lash that hits.
  tentacleHit: [{ id: 7473 }],
  // DT2_WHISPERER_HIT_01, on her centre.
  bossHit: [{ id: 7487, range: 10 }],
  // Unnamed here: both on each of her melee swings, the second as its second hit lands.
  melee: [{ id: 7359 }, { id: 7444, delayCycles: 30 }],
  // MTA_DEPOSIT_ORB as the fragment pulses, TOB_SOTETSEG_TELEPORT_SHADOWREALM on each crossing.
  pulse: [{ id: 1664 }],
  crossing: [{ id: 3963 }],
  // DT2_WHISPERER_EGG_HATCH_04 on each seed stepped on. At the end _ALL_EGGS_HATCH_LAVRAE_RETURN_06 outside the Shadow Realm, and an unnamed one inside it.
  seedStomp: [{ id: 7263 }],
  seedsEnd: [{ id: 7480 }],
  seedsEndShadow: [{ id: 7311 }],
  // DT2_WHISPERER_SCREECH_SHORTER_BASS_02, _ATT_SCREECH_RISE_WOOSH_05 and _RISE_STUTTER_01, before the first blast only.
  screechRise: [{ id: 7365 }, { id: 7308, delayCycles: 2 }, { id: 7275, delayCycles: 3 }],
  // DT2_WHISPERER_AREA_WATER_RIPPLE_04, _SCREECH_BASS_01, _ATTACK_SCREECH_04, _SCREECH_CIRCLE_PROJECTION_04, _ATTACK_TENTACLES_RELAX_01.
  screechBlast: [
    { id: 7437 },
    { id: 7325 },
    { id: 7415, delayCycles: 2 },
    { id: 7293, delayCycles: 5 },
    { id: 7459, delayCycles: 15 },
  ],
  // DT2_WHISPERER_GHOST_PROJECTILE_02, _SOULS_LANDING_06, GHOST_HIT.
  soulsCast: [{ id: 7412 }],
  soulsLand: [{ id: 7406 }],
  soulDeath: [{ id: 439 }],
  // DT2_WHISPERER_SOUL_PROJECTILE_TO_WHISPERER_05 for the souls left, _ATTACK_SCREECH_04 and _SUMMON_SOULS_END_RELAX_01 at every chant's end, then _NIGHTMARE_01 on her centre.
  soulsReturn: [{ id: 7297 }],
  soulsEnd: [{ id: 7415 }, { id: 7312, delayCycles: 76 }],
  soulsReward: [{ id: 7310, range: 15 }],
  // ENTANGLE_CAST_AND_FIRE as she casts the bind, and as it lands DT2_WHISPERER_GREEN_BIND_04.
  bindCast: [{ id: 151 }],
  bindLand: [{ id: 7461 }],
  // SELFHEAL as she heals into the enrage.
  enrageHeal: [{ id: 167 }],
};

function isCue(value: unknown): value is WhispererAudioCue {
  return typeof value === 'string' && Object.hasOwn(CUE_SOUNDS, value);
}

export const whispererAudioRules: Record<string, SoundRule> = {
  [WHISPERER_AUDIO_EVENT]: {
    resolve: (event) => {
      if (event.type !== WHISPERER_AUDIO_EVENT || !isCue(event.cue)) return silent;
      const position = coordinateFrom(event.position);
      return play(
        // Only a sound with a range is an area sound; the bare ones never take the cue's position.
        CUE_SOUNDS[event.cue].map((sound) => (sound.range === undefined ? { ...sound, position: null } : sound)),
        position ? { position } : undefined,
      );
    },
    preloadIds: [...new Set(Object.values(CUE_SOUNDS).flatMap((sounds) => sounds.map(({ id }) => id)))],
  },
};
