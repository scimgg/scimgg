import { describe, expect, it } from 'vitest';
import type { EncounterSnapshot } from '../../../core/encounters/snapshot';
import type { GameEvent } from '../../../core/events/types';
import { OLM_BODY_TICKS } from '../../../encounters/greatOlm/players';
import { Bzip2 } from '../../../rs/compression/Bzip2';
import { ArchiveSeqTypeLoader } from '../../../rs/config/seqtype/SeqTypeLoader';
import { openRealCache, REAL_CACHE_TEST_TIMEOUT_MS, skipWithoutRealCache } from '../../../test/helpers/real-cache';
import type { PartnerState, SimulationState } from '../../../types/simulation';
import { sequence } from '../../ghost/__tests__/ghostFixtures';
import { partnerEvent, partnerState, stood } from '../../partner/__tests__/partnerFixtures';
import {
  isPartnerPresentAt,
  PartnerTimeline,
  PLAYER_DEATH_CLIP_TICKS,
  PLAYER_DEATH_DELAY_TICKS,
  PLAYER_DEATH_SEQ_ID,
  partnerLife,
} from '../partnerTimeline';
import { type PlayerPrimaryCue, playerPrimarySpec } from '../replayPrimaryCues';

const resolve = (cue: PlayerPrimaryCue) => playerPrimarySpec(sequence(cue.sequenceIds[0]), cue.kind);

describe('PartnerTimeline', () => {
  it('holds each partner’s own cues alone, whatever frames had no partners', () => {
    const one = partnerState();
    const two = partnerState({ id: 'partner:2', position: [30, 30] });
    const timeline = new PartnerTimeline();
    const append = (tick: number, partners: PartnerState[] | undefined, events: GameEvent[]) =>
      timeline.append({ state: { currentTick: tick, partners } as SimulationState, events }, tick - 9);
    append(9, undefined, [partnerEvent(9, { type: 'item_consumed', actorId: 'partner:1' })]);
    append(10, [one, two], [partnerEvent(10, { type: 'item_consumed', actorId: 'partner:1' })]);
    append(11, [stood(one), stood(two)], []);

    const at = { cycle: 330, throughFrameIndex: 2 };
    expect(timeline.primary('partner:1', at, timeline, resolve)).toMatchObject({
      clip: { kind: 'consume' },
      elapsedTicks: 30,
    });
    expect(timeline.primary('partner:2', at, timeline, resolve)).toBeNull();
    expect(timeline.primary('partner:1', { cycle: 330, throughFrameIndex: 0 }, timeline, resolve)).toBeNull();
  });
});

describe('partnerLife', () => {
  const clip = { sequence: sequence(PLAYER_DEATH_SEQ_ID), kind: 'death' } as const;
  const dead = { id: 'partner:1', alive: false, diedTick: 20 };
  const falls = (20 + PLAYER_DEATH_DELAY_TICKS) * 30;

  it('stands until its death clip starts, plays it, then is gone', () => {
    expect(partnerLife({ ...dead, alive: true }, 9999, () => clip).kind).toBe('standing');
    expect(partnerLife(dead, falls - 1, () => clip).kind).toBe('standing');
    expect(partnerLife(dead, falls + 40, () => clip)).toMatchObject({
      kind: 'dying',
      clip: { clip, elapsedTicks: 40 },
    });
    expect(partnerLife(dead, falls + 120, () => clip).kind).toBe('gone');
    expect([falls + 119, falls + 120].map((cycle) => isPartnerPresentAt(dead, cycle))).toEqual([true, false]);
  });

  it('goes as it would fall where there is no clip to play', () => {
    expect(partnerLife(dead, falls - 1, () => null).kind).toBe('standing');
    expect(partnerLife(dead, falls, () => null).kind).toBe('gone');
  });

  it('stays through the last tick its encounter keeps the body, on the ground or, without a clip, as it stood', () => {
    const encounter = { state: { partners: [{ id: 'partner:1', bodyLastTick: 28 }] } } as unknown as EncounterSnapshot;
    const goes = 29 * 30;
    for (const cycle of [falls, goes - 1]) {
      expect(partnerLife(dead, cycle, () => clip, encounter)).toMatchObject({
        kind: 'dying',
        clip: { clip, elapsedTicks: cycle - falls },
      });
      expect(partnerLife(dead, cycle, () => null, encounter).kind).toBe('standing');
    }
    for (const held of [clip, null]) expect(partnerLife(dead, goes, () => held, encounter).kind).toBe('gone');
    expect([goes - 1, goes].map((cycle) => isPartnerPresentAt(dead, cycle, encounter))).toEqual([true, false]);
    // Said of someone else, it changes nothing.
    expect(isPartnerPresentAt({ ...dead, id: 'partner:2' }, falls + 120, encounter)).toBe(false);
  });
});

describe.skipIf(skipWithoutRealCache('pinned'))('the player death clip in the pinned cache', () => {
  it('is frame-based, as the player’s poser needs, and on the ground before the body goes', {
    timeout: REAL_CACHE_TEST_TIMEOUT_MS,
  }, async () => {
    await Bzip2.initWasm();
    const { cache, info } = await openRealCache([2], 'pinned');
    const seq = new ArchiveSeqTypeLoader(info, cache.getIndex(2).getArchive(12)).load(PLAYER_DEATH_SEQ_ID);
    expect(seq.isSkeletalSeq()).toBe(false);
    const falling = (seq.frameLengths ?? []).slice(0, -1).reduce((total, length) => total + length, 0);
    expect(falling).toBeGreaterThan(0);
    expect(falling).toBeLessThan(PLAYER_DEATH_CLIP_TICKS * 30);
    // Its last frame lasts to the end of the longest stay any fight asks for, or the body would stand up again.
    const longest = (OLM_BODY_TICKS + 1 - PLAYER_DEATH_DELAY_TICKS) * 30;
    expect(falling + (seq.frameLengths?.at(-1) ?? 0)).toBeGreaterThan(longest);
  });
});
