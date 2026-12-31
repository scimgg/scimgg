import { isEncounterVisualEvent } from '../../../core/events/encounterVisual';
import {
  OLM_CRYSTAL_BURST_EVENT,
  OLM_PORTAL_WARP_EVENT,
  type PrayerSphereType,
} from '../../../encounters/greatOlm/constants';
import type { OlmCrystalBurstSnapshot, OlmPortalSnapshot } from '../../../encounters/greatOlm/snapshot';
import { OLM_SPOTANIMS } from '../../../npcs/olm/constants';
import { PrayerType } from '../../../types/simulation';
import { moveFactsOf, projectGroundClick } from '../../groundClick';
import { protectionAlreadyActive } from '../../guided';
import type {
  BeatApplicability,
  GroundClickAim,
  Guidance,
  Opportunity,
  Outcome,
  ProjectedMove,
  Sample,
  Tile,
} from '../../model';
import { olmState } from './binding';

/**
 * The isolated drills' readings of the fight: a Prayer Sphere, a Crystal Burst and the solo Teleport
 * Portal, each from the encounter's own facts (its visual cues, its snapshot's hazards and their ticks
 * remaining, its resolution events and damage record). Timings and their parity with natural casts
 * are pinned in `__tests__/isolatedDrills.test.ts`; the facts are in
 * `docs/encounters/great-olm-facts-spec.md` (Combat, Specials & Phases).
 */

type NotApplicable = Extract<BeatApplicability, { readonly kind: 'not-applicable' }>;

function sameTile(a: readonly number[], b: readonly number[]): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

const NEIGHBOURS: readonly Tile[] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

/** Some plain click among `candidates`, projected from the tell through `readsThrough`, that `aim` takes. */
function someClickAnswers(sample: Sample, aim: GroundClickAim, candidates: readonly Tile[]): boolean {
  const facts = moveFactsOf(sample);
  return candidates.some((to) => {
    const move = projectGroundClick(facts, { to }, [], aim.readsThrough);
    return !('unknown' in move) && aim.answeredBy(move).accepted;
  });
}

/**
 * The tiles the player was committed on from tick `from` through `to`, from the engine's own position
 * history (the sample's tick from its state). A tick the history no longer holds is left out.
 */
function committedTiles(sample: Sample, from: number, to: number): Tile[] {
  const tiles: Tile[] = [];
  for (let tick = from; tick <= to; tick++) {
    const at = tick === sample.tick ? sample.state.playerPosition : sample.state.playerHistory.get(tick);
    if (at !== undefined) tiles.push([at[0], at[1]]);
  }
  return tiles;
}

/* ------------------------------------------------------------------------------------------------
 * Prayer Spheres.
 * --------------------------------------------------------------------------------------------- */

export interface SphereFacts {
  /**
   * The words that tell the sphere apart in Olm's chat line as he fires it ("The Great Olm fires a
   * sphere of magical power your way."; facts spec, Prayer Spheres), capitalized to lead a line.
   */
  readonly cue: string;
  readonly projectile: number;
  readonly impact: number;
  readonly prayer: PrayerType;
  /** The protection prayer's name, as the game spells it. */
  readonly prayerName: string;
}

export const SPHERES: Readonly<Record<PrayerSphereType, SphereFacts>> = {
  magic: {
    cue: 'Magical power',
    projectile: OLM_SPOTANIMS.magicSphere,
    impact: OLM_SPOTANIMS.magicSphereHit,
    prayer: PrayerType.ProtectMagic,
    prayerName: 'Protect from Magic',
  },
  range: {
    cue: 'Accuracy and dexterity',
    projectile: OLM_SPOTANIMS.rangeSphere,
    impact: OLM_SPOTANIMS.rangeSphereHit,
    prayer: PrayerType.ProtectRange,
    prayerName: 'Protect from Missiles',
  },
  melee: {
    cue: 'Aggression',
    projectile: OLM_SPOTANIMS.meleeSphere,
    impact: OLM_SPOTANIMS.meleeSphereHit,
    prayer: PrayerType.ProtectMelee,
    prayerName: 'Protect from Melee',
  },
};

const SPHERE_TYPES = Object.keys(SPHERES) as PrayerSphereType[];

/**
 * A Prayer Sphere lands six ticks after Olm fires it, and its damage, if any, the tick after (facts
 * spec: `endDelayCycles = 180`, 6 ticks in solo; the hitsplat a tick after the impact graphic).
 */
export const SPHERE_LANDS_AFTER = 6;

/** The decision for `sphere`: its chat words, then the prayer they call for. */
export function spherePrompt(sphere: PrayerSphereType): string {
  const { cue, prayerName } = SPHERES[sphere];
  return `${cue}: ${prayerName}.`;
}

/** The sphere Olm fired on this sample, from its projectile; null on any other. */
export function sphereFired(sample: Sample): PrayerSphereType | null {
  for (const event of sample.events) {
    if (!isEncounterVisualEvent(event)) continue;
    for (const projectile of event.projectiles) {
      const sphere = SPHERE_TYPES.find((type) => SPHERES[type].projectile === projectile.spotAnimId);
      if (sphere !== undefined) return sphere;
    }
  }
  return null;
}

/** The sphere that landed on the player on this sample, from its impact graphic; null on any other. */
export function sphereLanded(sample: Sample): PrayerSphereType | null {
  for (const event of sample.events) {
    if (!isEncounterVisualEvent(event)) continue;
    for (const graphic of event.graphics) {
      const sphere = SPHERE_TYPES.find((type) => SPHERES[type].impact === graphic.spotAnimId);
      if (sphere !== undefined) return sphere;
    }
  }
  return null;
}

/** A Prayer Sphere hit the player on this sample: the encounter's damage record for it. */
export function sphereHit(sample: Sample): boolean {
  return sample.state.damageHistory.some((hit) => hit.source === 'OlmPrayerSphere' && hit.tick === sample.tick);
}

export function sphereFiredOpportunity(within: number): Opportunity {
  return { name: 'a Prayer Sphere', within, matches: (sample) => sphereFired(sample) !== null };
}

export const SPHERE_BLOCK = 'blocking the Prayer Sphere';

/**
 * The cycle's sphere did no damage: it landed on its tick and its damage tick passed with no hit.
 * Read from the encounter's own record of the hit, never a hit's `prayedCorrectly` (the hit is
 * typeless): the encounter decides at impact whether the matching prayer was on.
 */
export const sphereBlocked: Outcome = {
  name: SPHERE_BLOCK,
  observe: (sample, cycle) => {
    const fired = sphereFired(cycle.start);
    if (fired === null) return null;
    const { cue, prayerName } = SPHERES[fired];
    if (sphereHit(sample)) {
      return { passed: false, reason: `"${cue}" means ${prayerName}. It wasn't on when the sphere landed.` };
    }
    if (cycle.offset === SPHERE_LANDS_AFTER && sphereLanded(sample) !== fired) {
      return { passed: false, reason: 'The sphere did not land when it should have.' };
    }
    return cycle.offset > SPHERE_LANDS_AFTER ? { passed: true } : null;
  },
};

/** A protection prayer the tell already shows on is not asked for again: the click would turn it off. */
export const sphereGuidance: Guidance = {
  applies: ({ resolved, sample }) => {
    if (!protectionAlreadyActive(resolved, sample)) return undefined;
    const name = SPHERE_TYPES.map((type) => SPHERES[type]).find(
      (sphere) => sphere.prayer === sample.state.activePrayer,
    )?.prayerName;
    return { kind: 'satisfied', reason: `${name ?? 'That prayer'} is already on.` };
  },
};

/* ------------------------------------------------------------------------------------------------
 * Crystal Burst.
 * --------------------------------------------------------------------------------------------- */

/** Crystal Burst erupts four ticks after it is cast (facts spec, Left Claw Specials: `T + 4`). */
export const BURST_ERUPTS_AFTER = 4;

/** The Crystal Burst still to erupt, if any. */
export function pendingBurst(sample: Sample): OlmCrystalBurstSnapshot | null {
  return olmState(sample)?.crystalBursts.find((burst) => !burst.erupted) ?? null;
}

/** The burst cast on this sample: one with all its ticks still to run. */
function newBurst(sample: Sample): OlmCrystalBurstSnapshot | null {
  return olmState(sample)?.crystalBursts.find((burst) => burst.ticksRemaining === BURST_ERUPTS_AFTER) ?? null;
}

/** A Crystal Burst hit the player on this sample: the encounter's damage record for it. */
export function burstHit(sample: Sample): boolean {
  return sample.state.damageHistory.some((hit) => hit.source === 'OlmCrystalBurst' && hit.tick === sample.tick);
}

/** The burst erupted on this sample, on `tile`: the encounter's eruption event. */
export function burstErupted(sample: Sample, tile: Tile): boolean {
  return sample.events.some(
    (event) =>
      event.type === OLM_CRYSTAL_BURST_EVENT &&
      Array.isArray(event.position) &&
      sameTile(event.position as readonly number[], tile),
  );
}

export function burstOpportunity(within: number): Opportunity {
  return { name: 'the Crystal Burst', within, matches: (sample) => newBurst(sample) !== null };
}

export const BURST_DODGE = 'dodging Crystal Burst';

/**
 * The cycle's burst erupted without hitting the player: once it has erupted it cannot hit anyone. A
 * hit says whether the learner had stepped clear before it, from the tiles they were committed on
 * from the cycle's start through the tick before the eruption (the eruption's shove is not theirs).
 */
export const burstDodged: Outcome = {
  name: BURST_DODGE,
  observe: (sample, cycle) => {
    const burst = newBurst(cycle.start);
    if (burst === null) return null;
    const tile: Tile = [burst.x, burst.y];
    if (burstHit(sample)) {
      const steppedClear = committedTiles(sample, cycle.start.tick, sample.tick - 1).some(
        (each) => !sameTile(each, tile),
      );
      return {
        passed: false,
        reason: steppedClear
          ? 'You stepped back too soon. Stay clear until the crystals grow.'
          : 'You were still on the crystals when they grew. Step off as soon as they appear.',
      };
    }
    return burstErupted(sample, tile) ? { passed: true } : null;
  },
};

export const BURST_PROMPT = 'Step off the crystals.';
/** A later hold, for a learner whose walk would take them back on. */
const BURST_REHOLD = 'Stay clear until the crystals grow.';

/**
 * Any click that has the player off the burst's tile on the tick before it erupts: the eruption hits
 * the tile the player stands on as its tick begins (facts spec: hazards judge the start-of-tick tile).
 * Not applicable once no click can get them off in time.
 */
export function burstAim(sample: Sample, instruction = BURST_PROMPT): GroundClickAim | NotApplicable {
  const burst = pendingBurst(sample);
  if (burst === null) return { kind: 'not-applicable', reason: 'The crystals have already grown.' };
  const tile: Tile = [burst.x, burst.y];
  const readsThrough = sample.tick + burst.ticksRemaining - 1;
  const aim: GroundClickAim = {
    instruction,
    readsThrough,
    checks: [BURST_DODGE],
    answeredBy: (move: ProjectedMove) =>
      sameTile(move.at(readsThrough), tile)
        ? { accepted: false, reason: 'That leaves you on the crystals when they grow.' }
        : { accepted: true },
  };
  const [x, y] = sample.state.playerPosition;
  const candidates = NEIGHBOURS.map(([dx, dy]): Tile => [x + dx, y + dy]);
  return someClickAnswers(sample, aim, candidates)
    ? aim
    : { kind: 'not-applicable', reason: "It's too late to step off: the crystals grow before you can move." };
}

/**
 * The step off, wherever the learner stands, and again on every later tell while the burst is still
 * to erupt: a learner walking back onto the crystals is asked to stay clear of them. Quiet for one
 * whose walk keeps them clear, as making no click answers it.
 */
export const burstGuidance: Guidance = {
  groundClickAim: ({ sample }) => burstAim(sample),
  unmarkedGroundClick: ({ sample }) =>
    pendingBurst(sample) === null ? undefined : { prompt: BURST_REHOLD, aim: burstAim(sample, BURST_REHOLD) },
};

/* ------------------------------------------------------------------------------------------------
 * The solo Teleport Portal.
 * --------------------------------------------------------------------------------------------- */

/** The portal shows from two ticks after the cast and goes off at cast + 8 (facts spec, Teleport Portal). */
export const PORTAL_SHOWN_FOR = 6;

/** The portal on the floor, if any. */
export function shownPortal(sample: Sample): OlmPortalSnapshot | null {
  return olmState(sample)?.portals[0] ?? null;
}

/** The portal first shown on this sample. */
function newPortal(sample: Sample): OlmPortalSnapshot | null {
  return olmState(sample)?.portals.find((portal) => portal.ticksRemaining === PORTAL_SHOWN_FOR) ?? null;
}

/** The portal teleported the player on this sample: the encounter's warp event. */
export function portalWarped(sample: Sample): boolean {
  return sample.events.some((event) => event.type === OLM_PORTAL_WARP_EVENT);
}

export function portalOpportunity(within: number): Opportunity {
  return { name: 'the portal', within, matches: (sample) => newPortal(sample) !== null };
}

export const PORTAL_REACHED = 'avoiding the teleport';

/**
 * The cycle's portal went off without teleporting the player: they stood on it as it did. A teleport
 * says whether the learner had reached the portal before it, from the tiles they were committed on
 * from the cycle's start through the tick before it went off (the teleport itself is not theirs).
 */
export const portalReached: Outcome = {
  name: PORTAL_REACHED,
  observe: (sample, cycle) => {
    const portal = newPortal(cycle.start);
    if (portal === null) return null;
    if (portalWarped(sample)) {
      const tile: Tile = [portal.x, portal.y];
      const reached = committedTiles(sample, cycle.start.tick, sample.tick - 1).some((each) => sameTile(each, tile));
      return {
        passed: false,
        reason: reached
          ? 'You stepped off too soon. Stay on the portal until it goes off.'
          : 'You missed the portal. Run to it as soon as it appears.',
      };
    }
    const still = olmState(sample)?.portals.some((each) => each.id === portal.id) ?? false;
    return still ? null : { passed: true };
  },
};

export const PORTAL_PROMPT = 'Run onto the portal and wait.';

/**
 * A click that has the player on the portal's tile on the tick before it goes off: the portal reads
 * the tile the player stands on as its tick begins. Only that tile answers, and it is the marker. Not
 * applicable when no click on it gets there in time.
 */
export function portalAim(sample: Sample): GroundClickAim | NotApplicable {
  const portal = shownPortal(sample);
  if (portal === null) return { kind: 'not-applicable', reason: 'There is no portal on the floor.' };
  const tile: Tile = [portal.x, portal.y];
  const readsThrough = sample.tick + portal.ticksRemaining - 1;
  const aim: GroundClickAim = {
    instruction: PORTAL_PROMPT,
    readsThrough,
    checks: [PORTAL_REACHED],
    marks: [tile],
    answeredBy: (move: ProjectedMove) => {
      if (sameTile(move.at(readsThrough), tile)) return { accepted: true };
      return sameTile(move.to, tile)
        ? { accepted: false, reason: 'That gets you to the portal too late.' }
        : { accepted: false, reason: "That doesn't put you on the portal when it goes off." };
    },
  };
  return someClickAnswers(sample, aim, [tile])
    ? aim
    : { kind: 'not-applicable', reason: "You can't reach the portal before it goes off." };
}

/**
 * The run onto the portal, wherever the learner stands, and again on every later tell while it is on
 * the floor and a click could still put them on it as it goes off: a learner who steps off is asked
 * back. Quiet for one standing on it or running onto it in time, as making no click answers it, and
 * for one who can no longer get there, who has been told so on the first tell.
 */
export const portalGuidance: Guidance = {
  groundClickAim: ({ sample }) => portalAim(sample),
  unmarkedGroundClick: ({ sample }) => {
    if (shownPortal(sample) === null) return undefined;
    const aim = portalAim(sample);
    return 'kind' in aim ? undefined : { prompt: PORTAL_PROMPT, aim };
  },
};
