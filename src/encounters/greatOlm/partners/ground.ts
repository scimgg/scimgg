import type { MovementPlan, TileOutcome, Trail } from '../../../core/partners/movement';
import { sameTile, type Tile } from '../../../core/partners/view';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { isOlmMainFloorTile, OLM_ENTRANCE_Y } from '../constants';
import {
  DEEP_BURN_DAMAGE,
  DEEP_BURN_PULSE_INTERVAL_TICKS,
  DEEP_BURN_PULSES,
  FLAME_WALL_LEAP_DAMAGE,
  FLAME_WALL_SCORCH_DAMAGE,
  OLM_ACID_POOL_DAMAGE,
  OLM_CRYSTAL_BOMB_DAMAGE_PER_RING,
  OLM_CRYSTAL_BOMB_RADIUS,
  OLM_CRYSTAL_BURST_DAMAGE,
  OLM_FALLING_CRYSTAL_DAMAGE,
  OLM_FALLING_CRYSTAL_SPLASH_DAMAGE,
  OLM_LIGHTNING_MAX_DAMAGE_P3,
  OLM_TARGETED_CRYSTAL_DAMAGE,
  OLM_TARGETED_CRYSTAL_LAND_TICKS,
  olmLifeSiphonDamage,
  olmPortalDamage,
} from '../hazards';
import type { OlmPartnerView } from './view';

/** What a role adds to the hazards: how much worse a tile is for its job on a tick, and where it would rather be. */
export interface OlmGroundPlan {
  readonly missed: (tick: number, held: Tile) => number;
  readonly distaste: MovementPlan['distaste'];
}

/** From here on whoever is waited for in a swap holds still, so that the other can arrive. */
const SWAP_HOLD_TICKS = 5;
/** Passing a burn on hurts someone else: worse than being seen, never worth a hit. */
const PASSES_BURN_ON = 2;
/** Every pulse after the first, for whoever catches a burn. */
const CAUGHT_BURN_DAMAGE = (DEEP_BURN_PULSES - 1) * DEEP_BURN_DAMAGE;

const distance = ([ax, ay]: Tile, [bx, by]: Tile): number => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/** What a tile does whichever way the character came to it. */
interface Settled {
  readonly hits: number;
  readonly maxDamage: number;
  readonly missed: number;
  readonly inAcid: boolean;
}

/**
 * What each tile of the room does to a player who holds it as a tick begins. How hard and when is the fight's own
 * (`hazards.ts`). Which tiles is private to `GreatOlmEncounter`, so it is written again here, and `olmGround.test.ts`
 * plays whole fights and holds the two to each other.
 */
export function olmGround(view: OlmPartnerView, { missed, distaste }: OlmGroundPlan): MovementPlan {
  const { self, tick: now } = view;
  /** Its own burn keeps another off this character only while it still has a pulse to come after the one in question. */
  const burnsUntil = view.burns.find(({ id }) => id === self.id)?.until ?? now;
  const others = view.party.filter(({ alive }) => alive);
  const pulses = view.burns.map(({ id, next, until }) => ({
    tile: id === self.id ? null : (others.find((player) => player.id === id)?.tile ?? null),
    own: id === self.id,
    // Judged on the tile held as the pulse's tick begins or as it ends, by who is processed first: so on both.
    at: (tick: number) =>
      [tick, tick - 1].find(
        (pulse) => pulse >= next && pulse <= until && (pulse - next) % DEEP_BURN_PULSE_INTERVAL_TICKS === 0,
      ) ?? null,
  }));
  const meet = meetingTile(view);
  const lastDrip = now + view.dripTicks;

  const onTile = (tick: number, held: Tile): Settled => {
    let hits = 0;
    let maxDamage = 0;
    let worse = missed(tick, held);
    const hit = (damage: number) => {
      hits += 1;
      maxDamage += damage;
    };
    // The next drip falls on the tile it already stands on, and those it ran over to get there.
    const inAcid =
      (view.dripTicks > 0 && tick > now + 1 && [self.tile, ...view.steps].some((tile) => sameTile(tile, held))) ||
      view.acid.some(({ tile, from, until }) => tick >= from && tick <= until && sameTile(tile, held));
    if (inAcid) hit(OLM_ACID_POOL_DAMAGE.max);
    for (const burst of view.bursts)
      if (burst.tick === tick && sameTile(burst.tile, held)) hit(OLM_CRYSTAL_BURST_DAMAGE.max);
    for (const bomb of view.bombs) {
      const rings = OLM_CRYSTAL_BOMB_RADIUS + 1 - distance(bomb.tile, held);
      if (bomb.tick === tick && rings > 0) hit(OLM_CRYSTAL_BOMB_DAMAGE_PER_RING * rings);
    }
    for (const { tile, dy } of view.bolts) {
      const at: Tile = [tile[0], tile[1] + dy * (tick - now)];
      if (sameTile(at, held) && isOlmMainFloorTile(at[0], at[1])) hit(OLM_LIGHTNING_MAX_DAMAGE_P3);
    }
    for (const crystal of view.falling) {
      if (crystal.tick !== tick) continue;
      const away = distance(crystal.tile, held);
      if (crystal.targeted) {
        if (away === 0) hit(OLM_TARGETED_CRYSTAL_DAMAGE.max);
      } else if (away <= 1) hit(away === 0 ? OLM_FALLING_CRYSTAL_DAMAGE.max : OLM_FALLING_CRYSTAL_SPLASH_DAMAGE.max);
    }
    for (const { corridorY, blocksOn, scorchesOn } of view.walls) {
      const away = Math.abs(held[1] - corridorY);
      if (tick === blocksOn && away === 1) hit(FLAME_WALL_LEAP_DAMAGE.max);
      // Between the walls as they close there is no way out before they scorch, which is further off than the search looks.
      if (away === 0 && (tick === blocksOn || tick === scorchesOn)) hit(FLAME_WALL_SCORCH_DAMAGE.max);
    }
    if (view.siphon?.tick === tick && !view.siphon.tiles.some((tile) => sameTile(tile, held))) {
      hit(olmLifeSiphonDamage(self.hp));
    }
    if (meet !== null && meet.tick === tick) {
      const away = distance(meet.tile, held);
      if (away > 0) hit(olmPortalDamage(3, away));
    }
    let catches = false;
    for (const pulse of pulses) {
      const on = pulse.at(tick);
      if (on === null) continue;
      if (pulse.own) worse += others.some(({ tile }) => distance(tile, held) <= 1) ? PASSES_BURN_ON : 0;
      else catches ||= on >= burnsUntil && pulse.tile !== null && distance(pulse.tile, held) <= 1;
    }
    if (catches) hit(CAUGHT_BURN_DAMAGE);
    return { hits, maxDamage, missed: worse, inAcid };
  };
  // The search asks this of the same few tiles for every path it tries, thousands of them while acid drips.
  const settled = new Map<number, Settled>();
  const settledOn = (tick: number, held: Tile): Settled => {
    const key = ((tick - now) * 256 + held[0]) * 256 + held[1];
    let known = settled.get(key);
    if (known === undefined) {
      known = onTile(tick, held);
      settled.set(key, known);
    }
    return known;
  };

  /** The drip on `tick` pools the tile the character starts it on and the one it ran through on the tick before. */
  const dripsOn = (tick: number, tile: Tile, { heldAfter, passedOn }: Trail): boolean => {
    const [from, to] = [heldAfter(tick - 2), heldAfter(tick - 1)];
    if (sameTile(to, tile)) return true;
    // Which tile it runs through takes working out, so not where it cannot be this one.
    if (sameTile(from, to) || distance(from, tile) !== 1 || distance(tile, to) !== 1) return false;
    const passed = passedOn(tick - 1);
    return passed !== null && sameTile(passed, tile);
  };

  const outcome = (tick: number, held: Tile, trail: Trail): TileOutcome | null => {
    if (held[1] < OLM_ENTRANCE_Y) return null;
    let { hits, maxDamage } = settledOn(tick, held);
    const { missed: worse, inAcid } = settledOn(tick, held);
    // A pool on a pool burns once.
    for (let pooled = now + 2; !inAcid && pooled < tick && pooled <= lastDrip; pooled++) {
      if (!dripsOn(pooled, held, trail)) continue;
      hits += 1;
      maxDamage += OLM_ACID_POOL_DAMAGE.max;
      break;
    }
    for (const drop of view.dropsOn) {
      if (drop + OLM_TARGETED_CRYSTAL_LAND_TICKS !== tick || !sameTile(trail.heldAfter(drop - 1), held)) continue;
      hits += 1;
      maxDamage += OLM_TARGETED_CRYSTAL_DAMAGE.max;
    }
    return hits === 0 && worse === 0 ? null : { hits, maxDamage, missed: worse };
  };

  return {
    outcome,
    atLeast: (tick, held) => (held[1] < OLM_ENTRANCE_Y ? null : settledOn(tick, held)),
    aimedAfter: [...Array.from({ length: view.dripTicks }, (_, n) => now + n), ...view.dropsOn.map((drop) => drop - 1)],
    distaste,
  };
}

/**
 * Where to stand as a portal goes off to be moved nowhere and hurt by nothing: on the portal, or on the tile of whoever
 * it swaps places with. Of two partners the one further down the roster goes to the other, who waits; the user may stay
 * or come, so a partner always goes to them.
 */
function meetingTile({ portal, self, tick }: OlmPartnerView): { readonly tile: Tile; readonly tick: number } | null {
  if (portal === null) return null;
  const waits = portal.withId !== null && portal.withId !== PLAYER_ACTOR_ID && self.id < portal.withId;
  if (!waits) return portal;
  return portal.tick - tick <= SWAP_HOLD_TICKS ? { tile: self.tile, tick: portal.tick } : null;
}
