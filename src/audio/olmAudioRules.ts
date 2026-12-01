import { isEncounterVisualEvent } from '../core/events/encounterVisual';
import { OLM_CLAW_SPECIAL_EVENT, OLM_PHASE_ANIM_EVENT } from '../encounters/greatOlm/constants';
import { OLM_SPOTANIMS } from '../npcs/olm/constants';
import { coordinateFrom, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

const OLM_AREA_SOUNDS = new Set<number>([
  OLM_SPOTANIMS.rangeAuto,
  OLM_SPOTANIMS.magicSphere,
  OLM_SPOTANIMS.rangeSphere,
  OLM_SPOTANIMS.meleeSphere,
  OLM_SPOTANIMS.healSpit,
]);

/**
 * Great Olm audio layer, mapped 1:1 from verified RSProx packet captures (`sub-843`,
 * `sub-3282`, `sub-3285`, `sub-3389`, `sub-820`) and OpenRS2 cache 2772 synth patches.
 */
export const olmAudioRules: Record<string, SoundRule> = {
  encounter_visual: {
    resolve: (event) => {
      if (!isEncounterVisualEvent(event)) return silent;
      const sounds: TimedSound[] = [];
      const emittedLaunchSounds = new Set<number>();

      const pushLaunchOnce = (sound: TimedSound): void => {
        if (emittedLaunchSounds.has(sound.id)) return;
        emittedLaunchSounds.add(sound.id);
        sounds.push(sound);
      };

      for (const proj of event.projectiles) {
        if (proj.spotAnimId === OLM_SPOTANIMS.magicAuto) {
          pushLaunchOnce({
            id: 3749,
            delayCycles: 12,
            position: proj.sourcePosition,
            range: 13,
            channel: 'area',
          });
        } else if (OLM_AREA_SOUNDS.has(proj.spotAnimId)) {
          pushLaunchOnce({
            id: 1784,
            position: proj.sourcePosition,
            range: 13,
            channel: 'area',
          });
        }
      }

      for (const graphic of event.graphics) {
        const position = graphic.target.kind === 'tile' ? graphic.target.position : undefined;
        if (graphic.spotAnimId === OLM_SPOTANIMS.crystalBurstShatter) {
          sounds.push({
            id: 3821,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            ...(position ? { position, range: 13, channel: 'area' as const } : {}),
          });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.fallingCrystalShatter) {
          sounds.push({
            id: 1021,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            ...(position ? { position, range: 13, channel: 'area' as const } : {}),
          });
        }
      }

      return sounds.length > 0 ? play(sounds) : silent;
    },
    preloadIds: [1021, 1784, 3749, 3821],
  },
  [OLM_CLAW_SPECIAL_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_CLAW_SPECIAL_EVENT) return silent;
      const position = coordinateFrom(event.position);
      return play({
        id: 1551,
        ...(position ? { position, range: 15, channel: 'area' as const } : {}),
      });
    },
    preloadIds: [1551],
  },
  [OLM_PHASE_ANIM_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_PHASE_ANIM_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const areaOpts = position ? { position, range: 15, channel: 'area' as const } : {};
      if (event.kind === 'rise') {
        return play([
          { id: 3405, ...areaOpts },
          { id: 1021, ...areaOpts },
        ]);
      }
      if (event.kind === 'fall') {
        return play({ id: 3405, ...areaOpts });
      }
      return silent;
    },
    preloadIds: [1021, 3405],
  },
};
