import { describe, expect, it, vi } from 'vitest';
import type { EncounterVisualEvent } from '../../core/events/encounterVisual';
import type { GameEvent } from '../../core/events/types';
import {
  VERZIK_AUDIO_CAPTURE,
  VERZIK_GREEN_HIT_AUDIO,
  VERZIK_NPC_HIT_AUDIO,
  VERZIK_TORNADO_AUDIO,
  VERZIK_TRANSFER_AUDIO,
  VERZIK_YELLOW_HIT_AUDIO,
} from '../../encounters/verzik/__tests__/fixtures/verzikAudioCapture';

import type { Coordinate } from '../../types/simulation';
import type { AudioEngine } from '../AudioEngine';
import { EventAudioPlayer } from '../EventAudioPlayer';
import { FRAME_SOUND_IDS } from '../frameSoundManifest';
import { verzikAudioRules } from '../verzikAudioRules';

function playback(events: GameEvent[], listener: Readonly<Coordinate>) {
  const play = vi.fn();
  const audio = new EventAudioPlayer({ play } as unknown as AudioEngine, verzikAudioRules);
  audio.onEvents(events, [...listener]);
  return play.mock.calls;
}

function hear(events: GameEvent[], listener: Readonly<Coordinate>) {
  return playback(events, listener).map(([id, options]) => [id, options.delayMs ?? 0, options.channel]);
}

function visual(tick: number, clipId: string): EncounterVisualEvent {
  return {
    type: 'encounter_visual',
    tick,
    eventId: 1,
    animations: [{ actorId: 'verzik-phase-two', clipId, delayCycles: 0 }],
    projectiles: [],
    graphics: [],
  };
}

function expected([id, cycles]: readonly [number, number, number]) {
  return [id, cycles * 20, 'area'];
}

function impact(tick: number, impact: string, position: readonly [number, number]): GameEvent {
  return { type: 'verzik_impact_audio', tick, eventId: 2, impact, position: [...position] };
}

describe('Verzik server audio', () => {
  it('plays the urn cast and evaluates the impact volume when it lands', () => {
    const { urn } = VERZIK_AUDIO_CAPTURE;
    const delayCycles = (urn.arrival - urn.windup) * 30;
    const event: EncounterVisualEvent = {
      ...visual(urn.windup, 'urnbomb'),
      graphics: [{ spotAnimId: 1584, target: { kind: 'tile', position: [...urn.mark] }, delayCycles, height: 0 }],
    };
    expect(hear([event], urn.mark)).toEqual([expected(urn.cast)]);
    const landing = impact(urn.arrival, 'urnbomb', urn.mark);
    expect(hear([landing], urn.mark)).toEqual([expected(urn.impact)]);
    const outsideImpact: Coordinate = [urn.mark[0] - urn.impact[2] - 1, urn.mark[1]];
    expect(hear([landing], outsideImpact)).toEqual([]);
  });

  it('plays the recorded bounce cues and begins the reaction sound on the original tile', () => {
    const { bounce } = VERZIK_AUDIO_CAPTURE;
    const movement: GameEvent = {
      type: 'player_forced_move',
      eventId: 2,
      tick: bounce.impact,
      from: [...bounce.from],
      to: [37, 22],
      sequenceId: 1157,
    };
    expect(hear([visual(bounce.windup, 'bounce'), movement], bounce.from)).toEqual(
      bounce.sounds.map((sound) => expected(sound)),
    );
    expect(hear([movement], [bounce.from[0] - 11, bounce.from[1]])).toEqual([]);
  });

  it('plays the release sounds and both purple landing sounds without repeating animation sounds', () => {
    const { purple, lightning, urn } = VERZIK_AUDIO_CAPTURE;
    const projectile = {
      sourcePosition: [32.5, 26.5] as Coordinate,
      target: { kind: 'tile' as const, position: [...purple.mark] as Coordinate },
      startHeight: 280,
      endHeight: 5,
      slope: 0,
      startOffset: 64,
      startDelayCycles: 21,
      endDelayCycles: 270,
    };
    const delayCycles = (purple.arrival - purple.windup) * 30;
    const purpleEvent: EncounterVisualEvent = {
      ...visual(purple.windup, 'urnbomb'),
      projectiles: [{ ...projectile, spotAnimId: 1586 }],
      graphics: [{ spotAnimId: 1589, target: projectile.target, delayCycles, height: 0 }],
    };
    expect(hear([purpleEvent], [35, 24])).toEqual([expected(urn.cast), expected(purple.launch)]);
    expect(hear([impact(purple.arrival, 'purple', purple.mark)], purple.mark)).toEqual(purple.impacts.map(expected));
    for (const [spotAnimId, sound] of [
      [1585, lightning.launch],
      [1591, [106, 21, 7]],
    ] as const) {
      const event = {
        ...visual(lightning.windup, 'urnbomb'),
        projectiles: [{ ...projectile, spotAnimId, endDelayCycles: 60 }],
      };
      expect(hear([event], lightning.source)).toEqual([expected(urn.cast), expected(sound)]);
    }
    const frames = new Set<number>(FRAME_SOUND_IDS);
    expect([1514, 1021, 3201, 205, 360, 684, 1715, 106].filter((id) => frames.has(id))).toEqual([]);
  });

  it('plays lightning, tornado and yellow contact sounds on their impact tiles', () => {
    const { lightning } = VERZIK_AUDIO_CAPTURE;
    const tornado = VERZIK_TORNADO_AUDIO;
    const yellow = VERZIK_YELLOW_HIT_AUDIO;
    const contacts = [
      { kind: 'lightning', tick: lightning.arrival, tile: lightning.recipient, sound: lightning.impact },
      { kind: 'tornado', tick: tornado.tick, tile: tornado.tile, sound: tornado.sound },
      { kind: 'yellow', tick: yellow.tick, tile: yellow.tile, sound: yellow.sound },
    ] as const;
    for (const { kind, tick, tile, sound } of contacts) {
      const event = impact(tick, kind, tile);
      expect(hear([event], tile)).toEqual([expected(sound)]);
      expect(hear([event], [tile[0] - sound[2] - 1, tile[1]])).toEqual([]);
    }
  });

  it('plays the green ball impact at its recipient and skips other hits', () => {
    const { tick, tile, damage, sound } = VERZIK_GREEN_HIT_AUDIO;
    const event = {
      type: 'hit_applied',
      eventId: 2,
      tick,
      targetId: 'player',
      targetPosition: [...tile] as Coordinate,
      attackKind: 'typeless',
      accurate: true,
      blocked: false,
      damage,
      prayedCorrectly: null,
    } as const;
    expect(hear([event], tile)).toEqual([expected(sound)]);
    expect(hear([event], [tile[0] + sound[2] + 1, tile[1]])).toEqual([]);
    expect(hear([{ ...event, targetId: 'partner:2' }], tile)).toEqual([expected(sound)]);
    expect(hear([{ ...event, accurate: undefined }], tile)).toEqual([]);
    expect(hear([{ ...event, attackKind: 'range_arrow' }], tile)).toEqual([]);
    expect(hear([{ ...event, targetId: 'verzik-phase-three' }], tile)).toEqual([]);
  });

  it('plays the spawn sound from the solo Matomenos tile during the red summon, as loud as a purple landing’s', () => {
    const { redSpawn } = VERZIK_AUDIO_CAPTURE;
    const event = visual(redSpawn.tick, 'reds');
    expect(hear([event], redSpawn.position)).toEqual([expected(redSpawn.sound)]);
    // The area-sound packet carries no volume (id, loops, delay, range, coord), so the summon's 684
    // gets the gain the purple landing's 684 gets on its own tile.
    const purple = playback([impact(redSpawn.tick, 'purple', redSpawn.position)], redSpawn.position).find(
      ([id]) => id === redSpawn.sound[0],
    );
    expect(purple).toBeDefined();
    expect(playback([event], redSpawn.position)[0]?.[1].volume).toBe(purple?.[1].volume);
    expect(hear([event], [redSpawn.position[0] + redSpawn.sound[2] + 1, redSpawn.position[1]])).toEqual([]);
  });

  it('plays the second Matomenos on its own tile, and a partner’s bounce where it happened', () => {
    const { redSpawn } = VERZIK_AUDIO_CAPTURE;
    expect(hear([impact(5, 'matomenosAppear', [35, 26])], [35, 26])).toEqual([expected(redSpawn.sound)]);
    const bounce = { type: 'player_forced_move', tick: 5, eventId: 3, from: [30, 26], to: [27, 26], sequenceId: 1157 };
    const own = hear([bounce as unknown as GameEvent], [30, 26]);
    expect(own).toHaveLength(1);
    expect(hear([{ ...bounce, actorId: 'partner:1' } as unknown as GameEvent], [30, 26])).toEqual(own);
    expect(hear([{ ...bounce, actorId: 'partner:1' } as unknown as GameEvent], [44, 16])).toEqual([]);
  });

  it.each(VERZIK_NPC_HIT_AUDIO)('plays the local NPC hit sound from capture tick $tick', ({
    tick,
    npcTypeId,
    sound,
  }) => {
    expect(hear([{ type: 'verzik_npc_hit_audio', eventId: 1, tick, npcTypeId }], [24, 20])).toEqual([
      [sound, 0, 'sfx'],
    ]);
  });

  it.each(Object.entries(VERZIK_TRANSFER_AUDIO))('plays the %s sounds on the transfer source tile', (kind, capture) => {
    const event = impact(capture.tick, kind, capture.tile);
    expect(hear([event], capture.tile)).toEqual(capture.sounds.map(expected));
    const farthest = Math.max(...capture.sounds.map((sound) => sound[2]));
    expect(hear([event], [capture.tile[0] + farthest + 1, capture.tile[1]])).toEqual([]);
  });
});
