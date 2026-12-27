import { ENCOUNTER_VISUAL_EVENT, isEncounterVisualEvent } from '../core/events/encounterVisual';
import { isCoreEvent } from '../core/events/types';
import { isPartnerActorId, PLAYER_ACTOR_ID } from '../core/players/playerIds';
import {
  VERZIK_ACTOR_ID,
  VERZIK_BOUNCE_PLAYER_SEQ_ID,
  VERZIK_BOUNCE_WINDUP_DELAY_CYCLES,
  VERZIK_DEATH_SOUND_EVENT,
  VERZIK_DEATH_SOUND_ID,
  VERZIK_IMPACT_AUDIO_EVENT,
  VERZIK_MATOMENOS_SPAWNS,
  VERZIK_NPC_HIT_AUDIO_EVENT,
  VERZIK_NPC_HIT_SOUNDS,
  VERZIK_PHASE_TWO_CENTER,
  VERZIK_PHASE_TWO_SPOTS,
} from '../encounters/verzik/constants';
import { coordinateFrom, pass, play, type SoundRules, silent, type TimedSound } from './EventAudioPlayer';

const PHASE_TWO_CAST = 1514;
const URNBOMB_IMPACT = 1021;
const BOUNCE_REACTION = 3201;
const NYLOCAS_APPEAR = 684;
const POWER_BLAST_IMPACT = 1418;
const TRANSFER_HEAL = 167;
const IMPACT_SOUNDS: ReadonlyMap<unknown, TimedSound[]> = new Map([
  ['urnbomb', [{ id: URNBOMB_IMPACT, range: 4 }]],
  ['lightning', [{ id: 581, range: 7 }]],
  [
    'purple',
    [
      { id: 360, range: 10 },
      { id: NYLOCAS_APPEAR, range: 7 },
    ],
  ],
  ['tornado', [{ id: 860, range: 6 }]],
  // G:t405 plays this at the recipient's pre-movement tile.
  ['yellow', [{ id: POWER_BLAST_IMPACT, range: 4 }]],
  // verzik-normal.txt t2306, t2310 and t2495, on the transfer's source tile (PhaseTwoCombat).
  ['athanatosHeal', [{ id: TRANSFER_HEAL, range: 6 }]],
  [
    'poisonTransfer',
    [
      { id: 1930, range: 6 },
      { id: 3423, delayCycles: 20, range: 8 },
    ],
  ],
  ['matomenosHeal', [{ id: TRANSFER_HEAL, range: 10 }]],
  // The second Matomenos of a summon. The first one's sound goes with her `reds` cue.
  ['matomenosAppear', [{ id: NYLOCAS_APPEAR, range: 7 }]],
]);
// These area sounds share the projectile's release delay in all 200 casts.
const RELEASE_SOUNDS = new Map<number, number>([
  [VERZIK_PHASE_TWO_SPOTS.lightning, 1715],
  [VERZIK_PHASE_TWO_SPOTS.purple, 205],
  [VERZIK_PHASE_TWO_SPOTS.blood, 106],
]);

export const verzikAudioRules: SoundRules = {
  [ENCOUNTER_VISUAL_EVENT]: {
    preloadIds: [PHASE_TWO_CAST, URNBOMB_IMPACT, NYLOCAS_APPEAR, ...RELEASE_SOUNDS.values()],
    resolve: (event) => {
      if (!isEncounterVisualEvent(event)) return pass;
      const windup = event.animations.find(({ actorId }) => actorId === VERZIK_ACTOR_ID);
      if (windup?.clipId === 'reds') {
        // A:t152 plays this area sound on the west add. Verzik's own sounds are on 8117.
        return play(NYLOCAS_APPEAR, { position: VERZIK_MATOMENOS_SPAWNS[0], range: 7 });
      }
      if (windup?.clipId === 'bounce') {
        // A:t20 plays the floor sounds before the reaction. The roar and
        // hands are already on frames of animation 8116.
        return play(
          [
            { id: PHASE_TWO_CAST, delayCycles: VERZIK_BOUNCE_WINDUP_DELAY_CYCLES },
            { id: URNBOMB_IMPACT, delayCycles: 25 },
          ],
          { position: VERZIK_PHASE_TWO_CENTER, range: 10 },
        );
      }
      if (windup?.clipId !== 'urnbomb') return pass;
      const sounds: TimedSound[] = [{ id: PHASE_TWO_CAST, position: VERZIK_PHASE_TWO_CENTER, range: 10 }];
      for (const projectile of event.projectiles) {
        const id = RELEASE_SOUNDS.get(projectile.spotAnimId);
        if (id !== undefined) {
          sounds.push({ id, position: VERZIK_PHASE_TWO_CENTER, range: 7, delayCycles: projectile.startDelayCycles });
        }
      }
      return play(sounds);
    },
  },
  hit_applied: {
    preloadIds: [POWER_BLAST_IMPACT],
    resolve: (event) => {
      // The green ball is this encounter's direct typeless hit on a player, whichever it stops at.
      // Environmental hits do not carry an accuracy result. E:t505 plays 1418 on landing.
      if (
        !isCoreEvent(event, 'hit_applied') ||
        !(event.targetId === PLAYER_ACTOR_ID || isPartnerActorId(event.targetId)) ||
        event.attackKind !== 'typeless' ||
        event.accurate !== true
      ) {
        return pass;
      }
      return play(POWER_BLAST_IMPACT, { position: coordinateFrom(event.targetPosition), range: 8 });
    },
  },
  player_forced_move: {
    preloadIds: [BOUNCE_REACTION],
    heardFromPartners: true,
    resolve: (event) =>
      isCoreEvent(event, 'player_forced_move') && event.sequenceId === VERZIK_BOUNCE_PLAYER_SEQ_ID
        ? play(BOUNCE_REACTION, { position: event.from, range: 10 })
        : pass,
  },
  [VERZIK_IMPACT_AUDIO_EVENT]: {
    preloadIds: [...IMPACT_SOUNDS.values()].flatMap((sounds) => sounds.map(({ id }) => id)),
    resolve: (event) => {
      const position = 'position' in event ? coordinateFrom(event.position) : undefined;
      const sounds = 'impact' in event ? IMPACT_SOUNDS.get(event.impact) : undefined;
      return position && sounds ? play(sounds, { position }) : silent;
    },
  },
  [VERZIK_NPC_HIT_AUDIO_EVENT]: {
    preloadIds: [...new Set(VERZIK_NPC_HIT_SOUNDS.values())],
    resolve: (event) => {
      const id =
        'npcTypeId' in event && typeof event.npcTypeId === 'number'
          ? VERZIK_NPC_HIT_SOUNDS.get(event.npcTypeId)
          : undefined;
      return id === undefined ? silent : play(id);
    },
  },
  [VERZIK_DEATH_SOUND_EVENT]: {
    preloadIds: [VERZIK_DEATH_SOUND_ID],
    resolve: (event) => {
      const tile = 'position' in event ? coordinateFrom(event.position) : undefined;
      // The nine recorded kills play a server area sound on Verzik's southwest tile.
      return tile ? play({ id: VERZIK_DEATH_SOUND_ID, range: 15, position: tile }) : silent;
    },
  },
};
