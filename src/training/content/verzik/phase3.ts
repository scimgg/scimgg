import { chebyshevDistanceToRect } from '../../../core/combat/chebyshevDistance';
import { isCoreEvent } from '../../../core/events/types';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { VERZIK_PHASE_THREE_ID, VERZIK_WEB_NPC_ID } from '../../../encounters/verzik/constants';
import { WEB_LIFETIME } from '../../../encounters/verzik/hazards';
import { saysMeleeRisk } from '../../../encounters/verzik/mistakes';
import { footprintDistance } from '../../../npcs/verzik/actors';
import type {
  GroundClickAim,
  Hazard,
  Measure,
  OffsetInput,
  Outcome,
  Sample,
  Situation,
  Tile,
  Variation,
} from '../../model';
import { beforeOffset, protect } from '../../tech';
import { attackOn, type Footprint, landingAim, sameTile, scytheLoadout, swung, trainingMenu } from './binding';

export const ATTACK = attackOn(VERZIK_PHASE_THREE_ID);
export const CLICK_VERZIK = 'Click Verzik.';
export const CLICK_UNDER = 'Click under Verzik.';
/** Said over the example as it steps under her, and as it clicks her from there. */
export const NO_MELEE_UNDER = "She can't melee you under her.";
export const KEEPS_HER_STILL = 'This click keeps her still.';
/** She steps after anyone she cannot reach, a tile diagonally off her corner included, and out from over anyone. */
export const holdsHer = (tile: Tile, her: Footprint): boolean => footprintDistance(her, [...tile]) === 1;
export const DRAWS_HER = 'Verzik would move if you run there. Stay right beside her.';
export const NOT_UNDER = "That click won't get you under Verzik.";

/** Her basic, whichever style she chose, starts on this sample: 1 on the count of every Phase 3 lesson that has one. */
export const herAttack = ({ events }: Sample): boolean =>
  events.some((event) => isCoreEvent(event, 'attack_started') && event.sourceId === VERZIK_PHASE_THREE_ID);

export const boss = (sample: Sample) => sample.state.npcs.find(({ id }) => id === VERZIK_PHASE_THREE_ID);

/** Phase 3 from one of its practice starts, with the player's health and prayer kept up. */
export function phaseThree(setup: {
  readonly mechanics: Situation['baseline']['mechanics'];
  readonly seed: number;
  readonly start: Tile;
  readonly prefix?: Situation['prefix'];
  readonly throughTick: number;
}): Situation {
  return {
    encounter: 'verzik',
    trainingMenu,
    baseline: {
      ...scytheLoadout,
      mechanics: { infiniteHealth: true, infinitePrayer: true, ...setup.mechanics },
      seeds: {},
      combatSeed: setup.seed,
      start: setup.start,
    },
    prefix: setup.prefix ?? [],
    throughTick: setup.throughTick,
  };
}

/** A lesson world with its own situation and example. */
type OpenerWorld = Pick<Variation, 'name'> & Required<Pick<Variation, 'situation' | 'example'>>;

/** One world of a tanking lesson: its seed, and the style of each shot she lands in it ('r' ranged, 'm' magic). */
interface Opener {
  readonly seed: number;
  readonly shots: string;
}

/**
 * The lesson's two worlds, by what she opens on. Watch switches prayer `switchesAfter` ticks after each attack in
 * `attacks` (offsets, one per shot), when nothing else is clicked; Guided leaves prayers to the learner.
 */
export function openers(lesson: {
  readonly sectionId: string;
  readonly route: readonly OffsetInput[];
  readonly attacks: readonly number[];
  readonly switchesAfter?: number;
  readonly situation: (seed: number) => Situation;
  readonly range: Opener;
  readonly magic: Opener;
}): [OpenerWorld, OpenerWorld] {
  const { sectionId, route, attacks, switchesAfter = 2, situation } = lesson;
  const world = (name: string, { seed, shots }: Opener): OpenerWorld => {
    const prayers = [...shots].flatMap((shot, index) =>
      shot === shots[index - 1]
        ? []
        : [beforeOffset(attacks[index] + switchesAfter, protect(shot === 'r' ? 'range' : 'magic'))],
    );
    const example = [...route, ...prayers].sort((a, b) => a.beforeOffset - b.beforeOffset);
    return { name, situation: situation(seed), example: { [sectionId]: example } };
  };
  return [world('Ranged first', lesson.range), world('Magic first', lesson.magic)];
}

/** A Scythe swing on one of the ticks `from` to `to`; `missed` is the reason given without one. */
export function swingCheck(name: string, missed: string, from: number, to = from): Outcome {
  return {
    name,
    observe: (sample) => {
      if (sample.tick < from) return null;
      if (swung(sample, VERZIK_PHASE_THREE_ID)) return { passed: true };
      return sample.tick < to ? null : { passed: false, reason: missed };
    },
  };
}

export const meleeRisk: Hazard = {
  name: 'Melee range on her attack',
  // A projectile rolled in reach is luck, so the chance of a melee is what counts.
  observe: ({ events }) =>
    saysMeleeRisk(events, PLAYER_ACTOR_ID)
      ? 'You were in melee range. If your step landed as she attacked, it was a tick late.'
      : null,
};

export const tornado: Hazard = {
  name: 'Tornado',
  observe: ({ state, tick }) =>
    state.damageHistory.some(
      (hit) => hit.tick === tick && hit.targetId === PLAYER_ACTOR_ID && hit.source === 'Verzik tornado',
    )
      ? 'The tornado caught you.'
      : null,
};

export const web: Hazard = {
  name: 'Web',
  observe: ({ state, walkHeld }) =>
    walkHeld &&
    state.npcs.some(
      ({ npcTypeId, position }) => npcTypeId === VERZIK_WEB_NPC_ID && sameTile(position, state.playerPosition),
    )
      ? 'A web caught you. Keep moving after each swing.'
      : null,
};

/** Whether a web binds whoever is on `at` after `tick`: all on one tile go with the first, and it binds a tick later. */
export function webBinds({ state }: Sample, at: Tile, tick: number): boolean {
  const landed = state.npcs.flatMap(({ npcTypeId, position, spawnTick }) =>
    npcTypeId === VERZIK_WEB_NPC_ID && sameTile(position, at) ? [spawnTick ?? tick] : [],
  );
  return landed.length > 0 && Math.min(...landed) + WEB_LIFETIME > tick + 1;
}

/** Whether each of her projectiles that lands on this sample was prayed against. */
const shots = (sample: Sample) =>
  sample.events.flatMap((event) =>
    isCoreEvent(event, 'hit_applied') &&
    event.targetId === PLAYER_ACTOR_ID &&
    (event.attackKind === 'magic_water' || event.attackKind === 'range_arrow')
      ? [event.prayedCorrectly]
      : [],
  );

/** Said on the first hit off prayer and not again: the measure counts the rest. `within` is the goal's. */
export const prayer = (within: number): Outcome => ({
  name: 'Prayer',
  reminder: { advice: 'Match your prayer to her attack.' },
  observe: (sample, { offset }) => {
    if (shots(sample).includes(false))
      return { passed: false, reason: "Your protection prayer didn't match the incoming attack." };
    return offset >= within ? { passed: true } : null;
  },
});

export const tankMeasures: readonly Measure[] = [
  { name: 'Scythe swings', observe: (sample) => Number(swung(sample, VERZIK_PHASE_THREE_ID)) },
  { name: 'Off-prayer hits', observe: (sample) => shots(sample).filter((prayed) => !prayed).length },
];

/** How far under her a tile is: 0 on the outermost tiles of her footprint, negative outside it. */
export const depthUnder = ([x, y]: Tile, { position: [bx, by], size }: Footprint) =>
  Math.min(x - bx, y - by, bx + size - 1 - x, by + size - 1 - y);

/**
 * A step under her, or clear of her melee range, on the next tick. One she is about to walk after must
 * be a tile further in or out, since she moves as the step lands.
 */
export function stepAim(sample: Sample, instruction: string, where: 'under' | 'away'): GroundClickAim | undefined {
  const verzik = boss(sample);
  if (!verzik) return undefined;
  const spare = footprintDistance(verzik, sample.state.playerPosition) === 1 ? 0 : 1;
  return landingAim({
    instruction,
    lands: sample.tick + 1,
    checks: [meleeRisk.name],
    refuse: (tile) => {
      if (where === 'under') return depthUnder(tile, verzik) >= spare ? null : NOT_UNDER;
      return chebyshevDistanceToRect(...tile, ...verzik.position, verzik.size) >= 2 + spare
        ? null
        : 'That click leaves you in melee range.';
    },
  });
}

/** Each attack avoided the way the lesson teaches, under her or out of her reach. `meleeRisk` has whoever is in it. */
export const avoidedFrom = (where: 'under' | 'away'): Hazard => ({
  name: where === 'under' ? 'Under her' : 'Clear of her',
  observe: (sample) => {
    const verzik = boss(sample);
    if (!verzik || !herAttack(sample)) return null;
    // She attacks before anyone moves that tick.
    const { size, previousPosition: position } = verzik;
    const under = depthUnder(sample.state.playerPreviousPosition, { position, size }) >= 0;
    if (under === (where === 'under')) return null;
    return under
      ? 'You were under Verzik as she attacked. Step out instead.'
      : "You weren't under Verzik as she attacked.";
  },
});
