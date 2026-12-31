// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { canSpawnOlmFlameWallAt } from '../../../../encounters/greatOlm/constants';
import { OLM_FIRE_WALL_ACTOR_PREFIX } from '../../../../npcs/olm/constants';
import {
  examplePlayed,
  follow,
  PROOF_TIMEOUT_MS,
  type ProofWorld,
  play,
  sampleOn,
  scripted,
  setUpProofEngine,
  WITH_ITEM_STATS,
} from '../../../__tests__/answersProof';
import { loadItemStats } from '../../../__tests__/testEngine';
import type { Sample, TakeInput, Tech, TickInput, Tile } from '../../../model';
import { beforeTick, variationName, variationsOf, walkTo } from '../../../tech';
import { SPECIAL_LAP } from '../acid';
import { clawSpecial, headAttacked, headFacing, type OlmWall, playerAttack } from '../binding';
import flameWall from '../flame-wall.tech';
import {
  DOUSE_ON,
  FLAME_CHECKS,
  FLAME_WITHIN,
  FLAME_WORLDS,
  type FlameWay,
  flameBurned,
  flameRow,
  flameSituation,
  opensOn,
  startFires,
  WAY_BACK,
} from '../flameWall';
import meleeRecover from '../melee-recover.tech';
import { ATTACK, LAP, LAP_TICKS, WALLS } from '../meleeCycle';
import { specialTile, standardTile } from '../standardTiles';
import { playMelee } from './meleeLearner';

/**
 * What 'Skip or escape a Flame Wall' teaches, on the engine and on both walls, under Olm's own casts: the rows no wall
 * fits on, the lap that takes his attack there, which Fires and which ticks still get out, and the way back into
 * the lap after.
 */
setUpProofEngine();

/** Fights in which he casts it on both walls: on the lap each way is played in. */
const SEEDS: Readonly<Record<FlameWay, readonly number[]>> = {
  skip: [1, 6, 7, 13, 14, 15, 20, 40],
  escape: [12, 27, 31, 45, 53, 69, 97, 131],
};
const proofOf = (wall: OlmWall, way: FlameWay, rolls?: { seed: number; combatSeed?: number }): ProofWorld => {
  const index = FLAME_WORLDS.findIndex((each) => each.wall === wall && each.way === way);
  const world = variationsOf(flameWall)[index];
  return {
    name: `${variationName(world)}, ${JSON.stringify(rolls)}`,
    world: rolls === undefined ? world : ({ ...world, situation: flameSituation({ wall, way }, rolls) } as Tech),
    example: [],
  };
};
const tileOf = (sample: Sample): Tile => [sample.state.playerPosition[0], sample.state.playerPosition[1]];
const at = (lap: number) => SPECIAL_LAP + lap;

describe.skipIf(!WITH_ITEM_STATS)('taking his attack where no Flame Wall fits', () => {
  it(
    'needs the row of the No wall here tile: one still fits on every row between it and the middle',
    () => {
      for (const wall of WALLS) {
        const proof = proofOf(wall, 'skip');
        const x = wall === 'east' ? 36 : 29;
        const [, taught] = specialTile(wall, 'noWall');
        const rows = new Map<number, boolean>();
        for (const y of wall === 'east' ? [35, 36, 37, 38, 39, 40, 41, 42, 43] : [51, 50, 49, 48, 47, 46, 45]) {
          const { samples } = play(proof, at(LAP.olmAttack), scripted([beforeTick(at(1), walkTo([x, y]))]));
          expect(tileOf(sampleOn(samples, at(LAP.olmAttack - 1))), proof.name).toEqual([x, y]);
          const attack = sampleOn(samples, at(LAP.olmAttack));
          expect(headAttacked(attack), `${proof.name}, ${y}`).toBe(true);
          rows.set(y, flameRow(attack) !== null);
        }
        expect(
          [...rows].flatMap(([y, stands]) => (stands ? [] : [y])),
          proof.name,
        ).toEqual([taught]);
        // The encounter's own rule, which Guided reads, says the same.
        const facing = headFacing(sampleOn(play(proof, at(1), scripted([])).samples, at(1)))!;
        for (const [y, stands] of rows) expect(canSpawnOlmFlameWallAt([x, y], facing, wall), `${y}`).toBe(stands);
      }
    },
    PROOF_TIMEOUT_MS,
  );

  const lapInputs = (wall: OlmWall, from: number, tile: Tile | null): TickInput[] => {
    const on = (lap: number, input: TakeInput) => beforeTick(from + lap, input);
    const thumb = walkTo(standardTile(wall, 'Thumb'));
    return [
      on(LAP.pinkyAttack, ATTACK),
      on(LAP.toThumb, tile === null ? thumb : walkTo(tile)),
      on(LAP.thumbAttack, ATTACK),
      ...(tile === null ? [] : [on(LAP.thumbAttack + 1, thumb), on(LAP.secondThumbAttack - 1, ATTACK)]),
      on(LAP.toTurn, walkTo(standardTile(wall, 'Mage Mid / Turn'))),
      on(LAP.turnAttack, ATTACK),
      on(LAP.toPinky, walkTo(standardTile(wall, 'Pinky'))),
    ];
  };

  it(
    'keeps every swing and turn of the lap, on this lap and the next, and never has a wall up',
    () => {
      const walls = { taught: 0, usual: 0 };
      for (const wall of WALLS) {
        for (const seed of SEEDS.skip) {
          const proof = proofOf(wall, 'skip', { seed });
          const twoLaps = (tile: Tile | null) =>
            play(
              proof,
              at(2 * LAP_TICKS),
              scripted([...lapInputs(wall, at(0), tile), ...lapInputs(wall, at(LAP_TICKS), tile)]),
            ).samples;
          const taught = twoLaps(specialTile(wall, 'noWall'));
          const swings = taught.filter((sample) => playerAttack(sample, 'melee', 'melee'));
          expect(
            swings.map(({ tick }) => tick - at(0)),
            proof.name,
          ).toEqual([1, 5, 9, 13, 17, 21, 25, 29]);
          for (const lap of [0, LAP_TICKS]) {
            expect(headFacing(sampleOn(taught, at(lap + LAP.turnAttack))), proof.name).toBe('MIDDLE');
            expect(headFacing(sampleOn(taught, at(lap + LAP_TICKS))), proof.name).toBe('RIGHT');
          }
          expect(
            taught.some((sample) => clawSpecial(sample) !== null),
            proof.name,
          ).toBe(false);
          if (taught.some((sample) => flameRow(sample) !== null)) walls.taught += 1;
          if (flameRow(sampleOn(twoLaps(null), at(LAP.olmAttack))) !== null) walls.usual += 1;
        }
      }
      expect(walls).toEqual({ taught: 0, usual: 2 * SEEDS.skip.length });
    },
    PROOF_TIMEOUT_MS,
  );
});

const opened = opensOn('escape');
/** The Fires as they can first be clicked. */
const firesOf = (proof: ProofWorld) =>
  sampleOn(play(proof, opened + 2, scripted([])).samples, opened + 2).state.npcs.filter((npc) =>
    npc.id.startsWith(OLM_FIRE_WALL_ACTOR_PREFIX),
  );
const douse = (targetId: string): TakeInput => ({ kind: 'action', action: { type: 'npcInteraction', targetId } });
const burned = (samples: readonly Sample[]) => samples.some(flameBurned);

describe.skipIf(!WITH_ITEM_STATS)('getting out of a Flame Wall', () => {
  it(
    'burns whoever stays between the walls, and nobody who puts out the fire beside them within five ticks',
    () => {
      for (const wall of WALLS) {
        const proof = proofOf(wall, 'escape');
        expect(burned(play(proof, opened + 12, scripted([])).samples), proof.name).toBe(true);
        const [beside] = startFires.spawnedIn(sampleOn(play(proof, opened + 2, scripted([])).samples, opened + 2));
        for (let late = 0; late <= 5; late++) {
          const on = opened + DOUSE_ON + late;
          const script = [
            beforeTick(on, douse(beside)),
            beforeTick(on + (late === 4 ? 1 : 2), walkTo(standardTile(wall, 'Pinky'))),
          ];
          const { samples } = play(proof, opened + 12, scripted(script));
          expect(burned(samples), `${proof.name}, ${late} late`).toBe(late === 5);
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'works through any Fire of either wall, by what Guided asks after it',
    () => {
      for (const wall of WALLS) {
        const proof = proofOf(wall, 'escape');
        const fires = firesOf(proof);
        expect(fires).toHaveLength(20);
        for (const { id, position } of fires) {
          const inputs = [beforeTick(opened + DOUSE_ON, douse(id))];
          const { samples, passed, said } = follow(proof, inputs, opened + DOUSE_ON, opened + FLAME_WITHIN + 1);
          const name = `${proof.name}, the fire on ${position}`;
          expect(burned(samples), name).toBe(false);
          expect({ passed, said }, name).toEqual({ passed: true, said: [] });
        }
      }
    },
    PROOF_TIMEOUT_MS,
  );

  it(
    'leaves the start as the way back into the cycle, for a learner who knows the taught words alone',
    async () => {
      const itemStats = await loadItemStats();
      const counts = { fights: 0, next: 0, noDamage: 0, back: 0 };
      for (const wall of WALLS) {
        for (const seed of SEEDS.escape.slice(0, 2)) {
          for (let combatSeed = 1; combatSeed <= 20; combatSeed++) {
            const proof = proofOf(wall, 'escape', { seed, combatSeed });
            const [beside] = startFires.spawnedIn(sampleOn(play(proof, opened + 2, scripted([])).samples, opened + 2));
            const { samples, cues, back } = playMelee({
              wall,
              itemStats,
              situation: proof.world.situation,
              played: [beforeTick(opened + DOUSE_ON, douse(beside))],
              lostOn: opened + DOUSE_ON + 1,
              through: opened + FLAME_WITHIN,
            });
            expect(burned(samples), proof.name).toBe(false);
            expect(cues[0], proof.name).toBe(opened + WAY_BACK.cueOn);
            counts.fights += 1;
            if (back === cues[0] + LAP_TICKS) counts.next += 1;
            else {
              // Nothing but a first swing for nothing, which `olm-melee-recover` meets too: he looks away.
              const quiet = sampleOn(samples, cues[0] + 2 * LAP.olmAttack);
              expect(headFacing(quiet), proof.name).toBe('MIDDLE');
              counts.noDamage += 1;
            }
            if (back !== null) counts.back += 1;
          }
        }
      }
      if (process.env.PROOF_COUNTS) process.stdout.write(`${JSON.stringify(counts)}\n`);
      expect(counts.next / counts.fights).toBeGreaterThan(0.5);
      expect(counts.back / counts.fights).toBeGreaterThan(0.75);
    },
    PROOF_TIMEOUT_MS,
  );
});

describe.skipIf(!WITH_ITEM_STATS)('Skip or escape a Flame Wall', () => {
  it(
    'is his own cast in every world, up as the way out opens and not before the other, and passes by following Guided alone',
    () => {
      for (const [index, world] of variationsOf(flameWall).entries()) {
        const { way, name } = FLAME_WORLDS[index];
        const proof: ProofWorld = { name, world, example: [] };
        // `follow` plays no click on what the cycle produced: the Fire is put out for it.
        const fire = examplePlayed(world).filter(
          ({ input }) => input.kind === 'action' && input.action.type === 'npcInteraction',
        );
        const [first] = way === 'escape' ? fire : [];
        const { samples, passed, said } = follow(
          proof,
          first === undefined ? [] : [first],
          first?.beforeTick ?? opensOn(way) - 1,
          opensOn(way) + FLAME_WITHIN + 1,
        );
        expect(samples[0].tick, name).toBe(opensOn(way));
        expect(flameRow(samples[0]) !== null, name).toBe(way === 'escape');
        expect({ passed, said }, name).toEqual({ passed: true, said: [] });
      }
    },
    PROOF_TIMEOUT_MS,
  );
});

it('sends a lap not kept or not started again to the way back alone, and the flames nowhere', () => {
  const [{ goal }] = flameWall.sections;
  const own: readonly string[] = Object.values(FLAME_CHECKS);
  for (const { name, practicedIn } of goal.expect) {
    expect(practicedIn, name).toBe(own.includes(name) ? undefined : meleeRecover.id);
  }
});
