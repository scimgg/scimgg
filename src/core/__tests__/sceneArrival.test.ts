import { describe, expect, it } from 'vitest';
import { SceneArrival, type ShownScene } from '../sceneArrival';

const live = (attempt: number, tick: number): ShownScene => ({ training: true, attempt, shown: 'live', tick });
const frame = (attempt: number, tick: number): ShownScene => ({ ...live(attempt, tick), shown: 'training-frame' });
const fight = (attempt: number, tick: number): ShownScene => ({ ...live(attempt, tick), training: false });

describe('SceneArrival', () => {
  it.each<{ readonly way: string; readonly from: readonly ShownScene[]; readonly to: ShownScene; settled: boolean }>([
    { way: 'a scene mounted on a prepared opening', from: [], to: live(1, 13), settled: true },
    { way: "an opening after the player's own fight", from: [fight(0, 40)], to: live(1, 13), settled: true },
    { way: 'an opening a tick after the last attempt', from: [live(1, 12)], to: live(2, 13), settled: true },
    { way: 'an opening on the tick the last attempt was on', from: [live(1, 13)], to: live(2, 13), settled: true },
    { way: 'a replay, back to the first frame', from: [live(1, 40)], to: frame(1, 13), settled: true },
    { way: 'a seek forward among frames', from: [frame(1, 13)], to: frame(1, 18), settled: true },
    { way: 'a step back', from: [frame(1, 18)], to: frame(1, 17), settled: true },
    { way: 'a step back onto the live fight', from: [frame(1, 18)], to: live(1, 17), settled: true },
    { way: 'the next live tick', from: [live(1, 13)], to: live(1, 14), settled: false },
    { way: 'a step on from the live fight', from: [live(1, 13)], to: frame(1, 14), settled: false },
    { way: 'a step on from a frame', from: [frame(1, 14)], to: frame(1, 15), settled: false },
    { way: 'a live clock catching up', from: [live(1, 13)], to: live(1, 16), settled: false },
    { way: 'a replay of a recording', from: [live(1, 40)], to: { ...live(1, 13), shown: 'replay' }, settled: false },
    { way: 'a run after training', from: [live(1, 40)], to: fight(2, 0), settled: false },
  ])('$way: finished on arrival $settled', ({ from, to, settled }) => {
    const arrival = new SceneArrival();
    for (const scene of from) arrival.next(scene);
    expect(arrival.next(to)).toBe(settled);
    // Rendered again, and again: the same answer while it is shown.
    expect(arrival.next({ ...to })).toBe(settled);
  });

  it('plays on from a frame as it was shown, once the fight has been replayed to it', () => {
    const arrival = new SceneArrival();
    arrival.next(live(1, 13));
    arrival.next(frame(1, 20));
    expect(arrival.next(live(2, 20)), 'after a seek').toBe(true);
    expect(arrival.next(live(2, 21))).toBe(false);
    expect(arrival.next(frame(2, 22)), 'a step on, still walking').toBe(false);
    expect(arrival.next(live(3, 22)), 'Play during it').toBe(false);
  });
});
