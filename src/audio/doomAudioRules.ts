import { isEncounterVisualEvent } from '../core/events/encounterVisual';
import {
  DOOM_ORB_EVENT,
  DOOM_ORB_IMPACT_EVENT,
  DOOM_SOUNDS,
  DOOM_SPOTANIMS,
  DOOM_STRUCK_EVENT,
} from '../encounters/doom/constants';
import type { Coordinate } from '../types/simulation';
import { coordinateFrom, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

const SPLITS = new Set<number>([DOOM_SPOTANIMS.rockSplitRange, DOOM_SPOTANIMS.rockSplitMagic]);

/** A sound to the player alone, as a `synth_sound` plays. */
function own(id: number, delayCycles = 0): TimedSound {
  return { id, ...(delayCycles > 0 ? { delayCycles } : {}), channel: 'sfx' };
}

/**
 * The Doom of Mokhaiotl's server-sent sounds (`DOOM_SOUNDS`, from the RSProx captures): each read off the
 * graphic or projectile the game sends with it, so it plays where and when that does. His clips' frame
 * sounds are the cache's (`FrameSoundTracker`).
 */
export const doomAudioRules: Record<string, SoundRule> = {
  encounter_visual: {
    resolve: (event) => {
      if (!isEncounterVisualEvent(event)) return silent;
      const sounds: TimedSound[] = [];
      const blast: Coordinate[] = [];
      let fallingRocks = 0;
      if (event.projectiles.some((projectile) => projectile.spotAnimId === DOOM_SPOTANIMS.beamHead)) {
        sounds.push(own(DOOM_SOUNDS.beamFire));
      }
      for (const graphic of event.graphics) {
        if (graphic.target.kind !== 'tile') {
          if (graphic.spotAnimId === DOOM_SPOTANIMS.beamImpact) sounds.push(own(DOOM_SOUNDS.beamImpact));
          else if (graphic.spotAnimId === DOOM_SPOTANIMS.larvaPlayerImpact) sounds.push(own(DOOM_SOUNDS.larvaLeak));
          continue;
        }
        const position = graphic.target.position;
        if (graphic.spotAnimId === DOOM_SPOTANIMS.rockImpact) {
          sounds.push({
            id: DOOM_SOUNDS.debrisImpact.id,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            position,
            range: DOOM_SOUNDS.debrisImpact.range,
            channel: 'area',
          });
        } else if (SPLITS.has(graphic.spotAnimId)) {
          sounds.push({ id: DOOM_SOUNDS.rockSplit.id, position, range: DOOM_SOUNDS.rockSplit.range, channel: 'area' });
        } else if (graphic.spotAnimId === DOOM_SPOTANIMS.burrowedExplosionAoe) {
          blast.push(position);
        } else if (graphic.spotAnimId === DOOM_SPOTANIMS.fallingRock) {
          fallingRocks++;
        }
      }
      if (blast.length > 0) {
        // One sound for a blast, from the larva's own tile: one in from the blast's south-west corner, for the
        // three by three and a giant's four by four alike (RSP: 100 of 100).
        const position: Coordinate = [Math.min(...blast.map(([x]) => x)) + 1, Math.min(...blast.map(([, y]) => y)) + 1];
        sounds.push({ id: DOOM_SOUNDS.larvaBlast.id, position, range: DOOM_SOUNDS.larvaBlast.range, channel: 'area' });
      }
      // The rumble, once for each batch of falling rocks, the copies overlapping as the server's do.
      for (let batch = 0; batch < Math.ceil(fallingRocks / DOOM_SOUNDS.burrowRocksPerRumble); batch++) {
        for (const part of DOOM_SOUNDS.burrowRumble) sounds.push(own(part.id, part.delayCycles));
      }
      return sounds.length > 0 ? play(sounds) : silent;
    },
    preloadIds: [
      DOOM_SOUNDS.debrisImpact.id,
      DOOM_SOUNDS.rockSplit.id,
      DOOM_SOUNDS.larvaBlast.id,
      DOOM_SOUNDS.beamFire,
      DOOM_SOUNDS.beamImpact,
      DOOM_SOUNDS.larvaLeak,
      ...DOOM_SOUNDS.burrowRumble.map((part) => part.id),
    ],
  },
  [DOOM_STRUCK_EVENT]: {
    resolve: (event) => {
      if (event.type !== DOOM_STRUCK_EVENT) return silent;
      const position = coordinateFrom('position' in event ? event.position : undefined);
      return play({
        id: DOOM_SOUNDS.struck.id,
        ...(position ? { position, range: DOOM_SOUNDS.struck.range, channel: 'area' as const } : {}),
      });
    },
    preloadIds: [DOOM_SOUNDS.struck.id],
  },
  // An orb of his own leaving him: its style's sound to the player alone, as the orb starts to fly.
  [DOOM_ORB_EVENT]: {
    resolve: (event) => {
      if (event.type !== DOOM_ORB_EVENT) return silent;
      const style = 'style' in event ? event.style : undefined;
      if (style !== 'range' && style !== 'magic' && style !== 'melee') return silent;
      const delayCycles = 'delayCycles' in event && typeof event.delayCycles === 'number' ? event.delayCycles : 0;
      return play(own(DOOM_SOUNDS.orb[style], delayCycles));
    },
    preloadIds: Object.values(DOOM_SOUNDS.orb),
  },
  // An orb landing on the player: its style's impact to the player alone, on the tick it lands.
  [DOOM_ORB_IMPACT_EVENT]: {
    resolve: (event) => {
      if (event.type !== DOOM_ORB_IMPACT_EVENT) return silent;
      const style = 'style' in event ? event.style : undefined;
      if (style !== 'range' && style !== 'magic' && style !== 'melee') return silent;
      return play(own(DOOM_SOUNDS.orbImpact[style]));
    },
    preloadIds: Object.values(DOOM_SOUNDS.orbImpact),
  },
};
