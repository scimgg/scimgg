import { describe, expect, it } from 'vitest';
import { missingTeaching, TECHS } from '../../../catalog';
import { resolvedTeaching } from '../../../tech';

/**
 * What every Yama lesson says around its example. It reads every Yama lesson there is, so a new one
 * is covered without being listed.
 */
const yama = TECHS.filter((tech) => tech.situation.encounter === 'yama_p3');

describe("Yama's lesson teaching", () => {
  it('finds the lessons', () => {
    expect(yama.length).toBeGreaterThan(0);
  });

  it('is complete in every world of every lesson', () => {
    expect(yama.flatMap(missingTeaching)).toEqual([]);
  });

  /**
   * A world's variation is what the learner reads at the tell: which attack Yama opens with, which way
   * a line of fireballs runs, how many waves come. Only the ending, said once the example is over,
   * may differ between worlds.
   */
  it('says nothing before the tell that tells one world from another', () => {
    for (const tech of yama) {
      const worlds = (tech.variations ?? []).map((_, index) => resolvedTeaching(tech, index));
      for (const world of worlds) {
        expect({ ...world, ending: undefined }, tech.id).toEqual({ ...resolvedTeaching(tech, 0), ending: undefined });
      }
    }
  });
});
