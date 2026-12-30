import { deserialize, serialize } from 'node:v8';
import { expect } from 'vitest';
import type { Sample } from '../model';

/**
 * A committed tick's whole state and events as bytes, for comparing two runs tick for tick. Taken as
 * the tick passes, so it needs no retained copy of the sample; like `retainSample` it leaves out the
 * cumulative histories and keeps the tick's own damage, and it leaves out the events' engine-lifetime ids.
 */
export function tickBytes({ tick, state, events }: Sample): Buffer {
  return serialize({
    state: {
      ...state,
      eventLog: [],
      damageHistory: state.damageHistory.filter((hit) => hit.tick === tick),
      playerHistory: null,
      primaryNpcHistory: null,
      npcs: state.npcs.map((npc) => ({ ...npc, history: null })),
    },
    events: events.map((event) => ({ ...event, eventId: null })),
  });
}

/**
 * Asserts two runs of {@link tickBytes} are deeply equal. Equal bytes are; ticks whose bytes differ are
 * read back and compared as `toEqual` does, which also says what differs.
 */
export function expectSameTicks(actual: readonly Buffer[], expected: readonly Buffer[]): void {
  expect(actual).toHaveLength(expected.length);
  for (const [index, bytes] of actual.entries()) {
    if (!bytes.equals(expected[index]))
      expect(deserialize(bytes), `tick ${index + 1}`).toEqual(deserialize(expected[index]));
  }
}
