import { isEncounterVisualEvent, type NpcProjectileCue } from '../core/events/encounterVisual';
import { PLAYER_ACTOR_ID } from '../core/players/playerIds';
import {
  OLM_ACID_SPLASH_EVENT,
  OLM_AUTO_HEAL_END_EVENT,
  OLM_CLAW_SPECIAL_EVENT,
  OLM_DOUSE_ITEM_METHOD,
  OLM_EXIT_CRYSTAL_EVENT,
  OLM_FIRE_DOUSED_EVENT,
  OLM_LIFE_SIPHON_HIT_EVENT,
  OLM_MAGIC_SPLASH_EVENT,
  OLM_PHASE_ANIM_EVENT,
  OLM_PORTAL_WARP_EVENT,
  OLM_TARGETED_CRYSTALS_CAST_EVENT,
  OLM_TRANSITION_WAVE_EVENT,
} from '../encounters/greatOlm/constants';
import { OLM_SPOTANIMS } from '../npcs/olm/constants';
import type { Coordinate } from '../types/simulation';
import { coordinateFrom, play, type SoundRule, silent, type TimedSound } from './EventAudioPlayer';

const OLM_SPHERE_PROJECTILES = new Set<number>([
  OLM_SPOTANIMS.magicSphere,
  OLM_SPOTANIMS.rangeSphere,
  OLM_SPOTANIMS.meleeSphere,
]);

/**
 * A Douse's sounds beside the splash, by `OLM_FIRE_DOUSED_EVENT.method`: the cast on the player and the
 * impact on the Fire's tile, 60 cycles late (range 10). Observed for Water Strike, Bolt and Wave and Ice
 * Rush and Blitz (`sub-3282`, `sub-3285`, `sub-3389`, live kills), and for a watering can (2401, 10 cycles
 * late; live kills, 8 of 8), which every water vessel shares (policy). Ice Burst and Barrage take their
 * combat cast and impact (`coreAudioRules`), as Rush and Blitz douse with theirs; Water Blast and Surge,
 * never seen douse, play the splash alone.
 */
const DOUSE_SOUNDS: Readonly<
  Record<string, { readonly cast?: number; readonly castDelayCycles?: number; readonly impact?: number }>
> = {
  'Water Strike': { cast: 211, impact: 212 },
  'Water Bolt': { cast: 209, impact: 210 },
  'Water Wave': { cast: 213, impact: 214 },
  'Ice Rush': { cast: 171, impact: 173 },
  'Ice Burst': { cast: 171, impact: 170 },
  'Ice Blitz': { cast: 171, impact: 169 },
  'Ice Barrage': { cast: 171, impact: 168 },
  [OLM_DOUSE_ITEM_METHOD]: { cast: 2401, castDelayCycles: 10 },
};

/**
 * Where a head projectile's launch sound plays from: the mouth tile. The projectile leaves from over the
 * tile's center (`mouth + 0.5`), but the game plays the sound from the tile itself, as it plays `324` from
 * the same mouth; distance is counted in whole tiles, so the center would cut a tile off the range.
 */
function mouthTileOf(proj: NpcProjectileCue): Coordinate {
  return [Math.floor(proj.sourcePosition[0]), Math.floor(proj.sourcePosition[1])];
}

/** Sound `id` from the event's `position`, heard within `range` tiles (unplaced without a position). */
function areaSoundRule(type: string, id: number, range: number): SoundRule {
  return {
    resolve: (event) => {
      if (event.type !== type) return silent;
      const position = coordinateFrom('position' in event ? event.position : undefined);
      return play({ id, ...(position ? { position, range, channel: 'area' as const } : {}) });
    },
    preloadIds: [id],
  };
}

/**
 * Great Olm audio layer, mapped 1:1 from verified RSProx packet captures (`sub-843`,
 * `sub-3282`, `sub-3285`, `sub-3389`, `sub-820`) and OpenRS2 cache 2772 synth patches. Delays and
 * ranges follow the outside.wiki encounter recordings (local archive, revisions 242/243; each sound's
 * evidence in great-olm-facts-spec.md). Each event carries the position the game plays its sound from
 * (`OLM_SOUND_ORIGINS`), not necessarily an NPC's tile.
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
            position: mouthTileOf(proj),
            range: 13,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.rangeAuto) {
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: mouthTileOf(proj),
            range: 15,
            channel: 'area',
          });
        } else if (OLM_SPHERE_PROJECTILES.has(proj.spotAnimId)) {
          pushLaunchOnce({
            id: 1784,
            delayCycles: 10,
            position: mouthTileOf(proj),
            range: 15,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.acidSpit) {
          // Acid Spray's spits to tiles: range 15; Acid Drip's at the player: range 13 (RSProx; live kills).
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: mouthTileOf(proj),
            range: proj.target.kind === 'tile' ? 15 : 13,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.healSpit) {
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: mouthTileOf(proj),
            range: 15,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.burnProjectile) {
          pushLaunchOnce({
            id: 585,
            position: mouthTileOf(proj),
            range: 13,
            channel: 'area',
          });
        } else if (proj.spotAnimId === OLM_SPOTANIMS.crystalBombProjectile && proj.startDelayCycles > 0) {
          // A Crystal Bomb, not an ambient falling crystal (the same spotanim, launched undelayed from
          // the ceiling): the head's launch sound once, and each bomb's own sound on its tile, timed to
          // its landing (RSProx `sub-820`, `sub-843`, `sub-3282`, `sub-3285`: every cast and bomb; the
          // game loops the bomb's sound 5 times, played here once). Scheduled at the cast as the game
          // sends it, so a phase jump or victory that clears the bomb in flight does not cancel it,
          // like the other delayed sounds here.
          pushLaunchOnce({
            id: 1784,
            delayCycles: 12,
            position: mouthTileOf(proj),
            range: 15,
            channel: 'area',
          });
          if (proj.target.kind === 'tile') {
            sounds.push({
              id: 3120,
              delayCycles: proj.endDelayCycles,
              position: proj.target.position,
              range: 10,
              channel: 'area',
            });
          }
        } else if (proj.spotAnimId === OLM_SPOTANIMS.fireWallTravel1) {
          // Once a cast for its two lead projectiles, from the mouth; nothing sounds at the walls' expiry
          // (RSProx `sub-3282`, `sub-3285`, Challenge Mode `sub-3389`).
          pushLaunchOnce({
            id: 3750,
            delayCycles: 12,
            position: mouthTileOf(proj),
            range: 13,
            channel: 'area',
          });
        }
      }

      for (const graphic of event.graphics) {
        const position = graphic.target.kind === 'tile' ? graphic.target.position : undefined;
        if (graphic.spotAnimId === OLM_SPOTANIMS.crystalBurstShatter) {
          // On the shatter, not the eruption, so a burst cleared in between is silent (RSProx: every
          // 1338 sends 3821 undelayed on its tile, 291/291).
          sounds.push({
            id: 3821,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            ...(position ? { position, range: 2, channel: 'area' as const } : {}),
          });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.targetedCrystalShatter) {
          sounds.push({
            id: 3821,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            ...(position ? { position, range: 3, channel: 'area' as const } : {}),
          });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.crystalBombExplode) {
          sounds.push({ id: 1021, ...(position ? { position, range: 10, channel: 'area' as const } : {}) });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.fallingCrystalShatter) {
          sounds.push({
            id: 1021,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            ...(position ? { position, range: 4, channel: 'area' as const } : {}),
          });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.lightning) {
          // Every fresh bolt tile sounds on it (13,327/13,327 recorded, `LkQFdwRQ@3452`).
          sounds.push({ id: 3887, ...(position ? { position, range: 3, channel: 'area' as const } : {}) });
        } else if (graphic.spotAnimId === OLM_SPOTANIMS.burnSpot) {
          // Only the burning player hears it.
          if (graphic.target.kind !== 'attached' || graphic.target.actorId !== PLAYER_ACTOR_ID) continue;
          sounds.push({
            id: 740,
            ...(graphic.delayCycles > 0 ? { delayCycles: graphic.delayCycles } : {}),
            channel: 'sfx',
          });
        }
      }

      return sounds.length > 0 ? play(sounds) : silent;
    },
    preloadIds: [585, 740, 1021, 1784, 3120, 3749, 3750, 3821, 3887],
  },
  [OLM_CLAW_SPECIAL_EVENT]: areaSoundRule(OLM_CLAW_SPECIAL_EVENT, 1551, 15),
  [OLM_MAGIC_SPLASH_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_MAGIC_SPLASH_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const delayCycles = typeof event.delayCycles === 'number' && event.delayCycles > 0 ? event.delayCycles : 0;
      return play({
        id: 227,
        ...(delayCycles > 0 ? { delayCycles } : {}),
        ...(position ? { position, range: 2, channel: 'area' as const } : {}),
      });
    },
    preloadIds: [227],
    heardFromPartners: true,
  },
  [OLM_TRANSITION_WAVE_EVENT]: areaSoundRule(OLM_TRANSITION_WAVE_EVENT, 3834, 15),
  // RSProx `sub-820`, `sub-3282`, `sub-3285`: every cast, from the mouth tile.
  [OLM_TARGETED_CRYSTALS_CAST_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_TARGETED_CRYSTALS_CAST_EVENT) return silent;
      const position = coordinateFrom(event.position);
      return play({ id: 324, delayCycles: 12, ...(position ? { position, range: 15, channel: 'area' as const } : {}) });
    },
    preloadIds: [324],
  },
  [OLM_PORTAL_WARP_EVENT]: { ...areaSoundRule(OLM_PORTAL_WARP_EVENT, 200, 3), heardFromPartners: true },
  // Every Acid Spray pool as it lands; a drip's pools are silent (RSProx).
  [OLM_ACID_SPLASH_EVENT]: areaSoundRule(OLM_ACID_SPLASH_EVENT, 3308, 3),
  [OLM_LIFE_SIPHON_HIT_EVENT]: areaSoundRule(OLM_LIFE_SIPHON_HIT_EVENT, 124, 10),
  [OLM_EXIT_CRYSTAL_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_EXIT_CRYSTAL_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const area = position ? { position, range: 10, channel: 'area' as const } : {};
      return play([
        { id: 1021, ...area },
        { id: 3821, delayCycles: 5, ...area },
      ]);
    },
    preloadIds: [1021, 3821],
  },
  [OLM_AUTO_HEAL_END_EVENT]: areaSoundRule(OLM_AUTO_HEAL_END_EVENT, 1551, 15),
  [OLM_PHASE_ANIM_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_PHASE_ANIM_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const areaOpts = position ? { position, range: 15, channel: 'area' as const } : {};
      // No 1021 on a rise: in the recordings a 1021 there is always a coincident falling-crystal shatter.
      if (event.kind === 'rise') {
        return play({ id: 3405, delayCycles: 15, ...areaOpts });
      }
      if (event.kind === 'fall') {
        return play({ id: 3405, ...areaOpts });
      }
      return silent;
    },
    preloadIds: [3405],
  },
  // A doused Fire's splash on its tile, 60 cycles late (RSProx `sub-3285`; every recorded douse), with the
  // method's own sounds (DOUSE_SOUNDS).
  [OLM_FIRE_DOUSED_EVENT]: {
    resolve: (event) => {
      if (event.type !== OLM_FIRE_DOUSED_EVENT) return silent;
      const position = coordinateFrom(event.position);
      const onFire = position ? { position, range: 10, channel: 'area' as const } : {};
      const method = typeof event.method === 'string' ? DOUSE_SOUNDS[event.method] : undefined;
      const sounds: TimedSound[] = [{ id: 1876, delayCycles: 60, ...onFire }];
      if (method?.cast !== undefined) sounds.push({ id: method.cast, delayCycles: method.castDelayCycles ?? 0 });
      if (method?.impact !== undefined) sounds.push({ id: method.impact, delayCycles: 60, ...onFire });
      return play(sounds);
    },
    preloadIds: [
      1876,
      ...Object.values(DOUSE_SOUNDS).flatMap((sounds) => [sounds.cast, sounds.impact].filter((id) => id !== undefined)),
    ],
    heardFromPartners: true,
  },
};
