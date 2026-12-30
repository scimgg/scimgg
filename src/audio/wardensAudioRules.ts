import { ENCOUNTER_VISUAL_EVENT, isEncounterVisualEvent } from '../core/events/encounterVisual';
import { ROW_FALL_FIRST_COLUMN, WARDENS_SPOTANIMS } from '../encounters/wardens/constants';
import { wardenRemainsClip } from '../npcs/wardens/actors';
import { WARDENS_PHANTOM_SPOTANIMS as PHANTOM } from '../npcs/wardens/constants';
import type { Coordinate } from '../types/simulation';
import { WARDENS_AUDIO_EVENT, type WardensAudioCue } from '../types/wardens';
import { pass, play, type SoundRules, silent, type TimedSound } from './EventAudioPlayer';

/** The Warden's center tile, for the sound he makes as he heals. */
const WARDEN_CENTER: Coordinate = [32, 34];

/** Zebak's launch and the burst his shot ends in, by the projectile he throws. */
const MAGIC_SHOT = { launch: 5823, burst: 5878 };
const RANGED_SHOT = { launch: 5819, burst: 5896 };
const ZEBAK_SHOT_SOUNDS: ReadonlyMap<number, { readonly launch: number; readonly burst: number }> = new Map([
  [PHANTOM.zebakMagic, MAGIC_SHOT],
  [PHANTOM.zebakMagicSecond, MAGIC_SHOT],
  [PHANTOM.zebakRanged, RANGED_SHOT],
  [PHANTOM.zebakRangedSecond, RANGED_SHOT],
]);
const ZEBAK_SPLITS: ReadonlySet<number> = new Set([PHANTOM.zebakMagicSplit, ...PHANTOM.zebakRangedSplits]);

/** Ba-Ba's rock as it is thrown and as it lands. */
const ROCK_SOUNDS: ReadonlyMap<number, readonly TimedSound[]> = new Map([
  [PHANTOM.babaRock, [{ id: 5949 }, { id: 6014, delayCycles: 150 }]],
  [PHANTOM.babaFastRock, [{ id: 5949 }, { id: 6014, delayCycles: 90 }]],
]);

/** The sounds around a row's fall. The fall itself is heard at the row, from its middle tile's flight. */
const ROW_SOUNDS: Readonly<Record<WardensAudioCue, readonly TimedSound[]>> = {
  rowWarning: [{ id: 1465 }, { id: 6160 }],
  rowDown: [{ id: 6216 }],
  rowSettled: [{ id: 6107 }],
};

function isRowCue(value: unknown): value is WardensAudioCue {
  return typeof value === 'string' && Object.hasOwn(ROW_SOUNDS, value);
}

/**
 * The server-played sounds of the enrage (docs/encounters/wardens-facts-spec.md, Sounds). The rest are
 * frame sounds of the clips, which `FrameSoundTracker` plays from the cache: listing one here would play
 * it twice.
 */
export const wardensAudioRules: SoundRules = {
  [WARDENS_AUDIO_EVENT]: {
    preloadIds: [1465, 6107, 6160, 6216],
    resolve: (event) =>
      event.type === WARDENS_AUDIO_EVENT && isRowCue(event.cue) ? play([...ROW_SOUNDS[event.cue]]) : silent,
  },
  [ENCOUNTER_VISUAL_EVENT]: {
    preloadIds: [167, 5819, 5823, 5878, 5884, 5896, 5949, 6014, 6044, 6116, 6124, 6143, 6153, 6219, 6247],
    resolve: (event) => {
      if (!isEncounterVisualEvent(event)) return pass;
      const sounds: TimedSound[] = [];
      if (event.animations.some(({ clipId }) => clipId === wardenRemainsClip(0))) {
        sounds.push({ id: 6143 }, { id: 6044, delayCycles: 330 });
      }
      for (const { spotAnimId, sourcePosition, endDelayCycles } of event.projectiles) {
        const shot = ZEBAK_SHOT_SOUNDS.get(spotAnimId);
        if (shot) sounds.push({ id: shot.launch }, { id: shot.burst, delayCycles: endDelayCycles });
        if (ZEBAK_SPLITS.has(spotAnimId)) sounds.push({ id: 5884, delayCycles: endDelayCycles });
        // The middle column falls on its row's first tick, so its tile marks that tick.
        const x = Math.floor(sourcePosition[0]);
        if (spotAnimId !== WARDENS_SPOTANIMS.fallenTile || x !== ROW_FALL_FIRST_COLUMN) continue;
        const position: Coordinate = [x, Math.floor(sourcePosition[1])];
        [6247, 6153, 6124, 6219].forEach((id, index) => {
          sounds.push({ id, delayCycles: index * 30, position, range: 9 });
        });
      }
      const graphics = new Set(event.graphics.map(({ spotAnimId }) => spotAnimId));
      for (const id of graphics) sounds.push(...(ROCK_SOUNDS.get(id) ?? []));
      if (graphics.has(WARDENS_SPOTANIMS.amascutEnrage)) sounds.push({ id: 167, position: WARDEN_CENTER, range: 10 });
      if (graphics.has(WARDENS_SPOTANIMS.bolt)) sounds.push({ id: 6116 });
      return sounds.length > 0 ? play(sounds) : pass;
    },
  },
};
