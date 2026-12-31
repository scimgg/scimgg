import { describe, expect, it } from 'vitest';
import { BANDOS_KIND } from '../../../../encounters/bandos/constants';
import { missingTeaching, TECHS } from '../../../catalog';

const LESSONS = TECHS.filter((tech) => tech.situation.encounter === BANDOS_KIND);

describe("Graardor's lessons", () => {
  it('give every world complete teaching', () => {
    expect(LESSONS.length).toBeGreaterThan(0);
    expect(LESSONS.flatMap(missingTeaching)).toEqual([]);
  });

  // The catalog checks that each key is a real method; this checks that no method goes unexplained.
  it('say why to choose each method the course teaches', () => {
    const methods = LESSONS[0].situation.trainingMenu?.methods ?? {};
    const topics = new Set(LESSONS.filter((tech) => tech.purpose === 'method').map((tech) => tech.topic));
    expect(new Set(Object.keys(methods))).toEqual(topics);
  });
});
