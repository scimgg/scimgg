import type { NpcActor } from '../../core/actors/NpcActor';
import type { Coordinate } from '../../types/simulation';

// Swinging Axes. Every value is fitted in docs/encounters/vardorvis-policy.md#swinging-axes to the `VARDORVIS_AXE_WAVES` and `VARDORVIS_PLAYER_HITS` fixtures.

// Tendril waves 8 ticks apart in both Awakened attempts (A1 16 of 19 gaps, A2 27 of 29; the rest span a Strangle, except one 10-tick gap in A1, OQ 26).
export const AXE_WAVE_INTERVAL_TICKS = 8;
// The first wave comes this many ticks after his first melee swing: A1 swing 21, wave 29; A2 swing 14, wave 22.
export const FIRST_AXE_WAVE_AFTER_SWING_TICKS = 8;
// The travelling axe (12227) spawns 3 ticks after its Large Tendril (12225) in every recorded wave.
export const AXE_DELAY_AFTER_TENDRIL_TICKS = 3;
// Every recorded travelling axe (A1 and A2) is gone 5 ticks after it appears, the tick the next wave's tendrils come. Its server tile runs a path step ahead of the recorded tick tile (every spawn record reads path[1], every despawn is 8 or 9 units short of path[5]), so it reaches the last route tile a tick before it goes and is removed after that tile's contact check.
export const AXE_TRAVEL_TICKS = 5;
// https://oldschool.runescape.wiki/w/Vardorvis/Strategies (Awakened: up to 96, about halved by Protect from Melee).
export const AXE_MAX_HIT = 96;
// The narrowest uniform roll that holds every recorded axe hit: A1 32's 14 through Protect from Melee is a roll of 28 or 29, the lowest of the 13 recorded (the packet logs add 45 with no overhead and 36 through it). Policy doc, Contact.
export const AXE_MIN_HIT = 28;
export const AXE_PRAYER_MULTIPLIER = 0.5;
// Awakened bleed (Wiki); every recorded A2 and P2 bleed hit and A1's after the teleport read 5 (A1's first bleed read 3, OQ 31).
export const AXE_BLEED_DAMAGE = 5;
// The bleed's core hits, ticks after the axe hit: every recorded bleed long enough has all three (P2 196, N2 42, A1 32, A2 42), whatever the player did.
const AXE_BLEED_CORE_OFFSETS = [6, 11, 16] as const;
// Its last hit: no recorded bleed hit came later, a run on + 16 included (P2 212).
export const AXE_BLEED_LAST_OFFSET_TICKS = 16;
// Each tick the player runs 2 tiles during the bleed adds a hit this many ticks later (P2 196, N2 42 and 179, every run step).
const AXE_BLEED_RUN_DELAY_TICKS = 2;

// NPC types, cache 2772 (build 242) and RuneLite runelite-api gameval NpcID (BSD-2-Clause, commit ba34df51158d41e86365be1250ae018e62b96d14), as tabulated in docs/encounters/vardorvis-facts-spec.md, and recorded size 3 in the npc_spawn records of both Awakened attempts.
export const VARDORVIS_TENDRIL_NPC_ID = 12225;
export const VARDORVIS_TRAVELLING_AXE_NPC_ID = 12227;
export const VARDORVIS_STATIC_AXE_NPC_ID = 12229;
const AXE_SIZE = 3;
// The render config's clip key for the tendril's throw, seq 10365: every recorded tendril (98 of 98) spawns on 10364 and is switched to 10365 one tick later, which plays once until it goes.
export const TENDRIL_THROW_CLIP = 'throw';

/** One recorded tendril and its axe's path. Tiles are the centre of the 3×3 footprint, local to the arena. */
export interface AxeRoute {
  readonly tendril: Coordinate;
  /** The tendril's recorded orientation (OSRS angle, 0 = south). */
  readonly ori: number;
  /** The axe's recorded centre on each tick from its spawn, ending on the tile it despawns from. `path[i]` is the footprint the contact check reads on tick `axeTick + i`, where the axe was put on the tick before: the axe is drawn a step ahead, on `path[i + 1]`, sliding from `path[i]`. */
  readonly path: readonly Coordinate[];
}

/** The route tile the contact check reads `ticksSinceAxe` ticks after the axe spawned, or null once it has gone. The axe stands there from the end of the tick before (`axeTrueTileAt`). */
export function axeTileAt(route: AxeRoute, ticksSinceAxe: number): Coordinate | null {
  const tile = route.path[ticksSinceAxe];
  return tile ? [tile[0], tile[1]] : null;
}

/** The axe's true tile, its centre, at the end of the tick `ticksSinceAxe` after it spawned: one path step ahead of the tile checked that tick, so the tile the player sees it on is the one the next tick's check reads. */
export function axeTrueTileAt(route: AxeRoute, ticksSinceAxe: number): Coordinate | null {
  return axeTileAt(route, ticksSinceAxe + 1);
}

/** Whether `tile` is inside the 3×3 footprint centred on `centre`. */
export function inFootprint(centre: Coordinate, tile: Coordinate): boolean {
  return Math.abs(tile[0] - centre[0]) <= 1 && Math.abs(tile[1] - centre[1]) <= 1;
}

/** The tendril's appearance hits a player standing in the 3×3 around `path[0]` on the tick it appears (no bleed). On the inner floor that holds the tendril's own footprint plus the row or column inward of it, where A2 216 was hit (docs/encounters/vardorvis-policy.md#contact). */
export function tendrilHits(route: AxeRoute, tile: Coordinate): boolean {
  return inFootprint(route.path[0], tile);
}

/** The travelling axe hits a player whose tile its footprint newly covers this tick: covered now, and not by the footprint it stood on a tick ago. Stepping into its wake is safe, which is what an axe skip relies on. The spawn step (`ticksSinceAxe` 1) has no wake: the server axe appears on `path[1]`, and `path[0]` is only where its model slides from, so every tile of `path[1]`'s footprint is new (docs/encounters/vardorvis-policy.md#contact). The caller allows one hit per axe. */
export function axeHits(route: AxeRoute, ticksSinceAxe: number, tile: Coordinate): boolean {
  const now = axeTileAt(route, ticksSinceAxe);
  if (!now || !inFootprint(now, tile)) return false;
  const before = ticksSinceAxe > 1 ? axeTileAt(route, ticksSinceAxe - 1) : null;
  return !before || !inFootprint(before, tile);
}

/** The core ticks of the bleed an axe hit at `hitTick` starts, the ones it has whatever the player does. */
export function bleedTicks(hitTick: number): number[] {
  return AXE_BLEED_CORE_OFFSETS.map((offset) => hitTick + offset);
}

/** The extra bleed hit a run step on `runTick` adds to the bleed from the axe hit at `hitTick`, or null once it would come after the bleed's last hit. A step on the hit's own tick counts; one that lands on a core tick or another extra merges with it. */
export function bleedRunHitTick(hitTick: number, runTick: number): number | null {
  const tick = runTick + AXE_BLEED_RUN_DELAY_TICKS;
  return runTick >= hitTick && tick <= hitTick + AXE_BLEED_LAST_OFFSET_TICKS ? tick : null;
}

const southWest = ([x, y]: Coordinate): Coordinate => [x - 1, y - 1];

function createAxeActor(id: string, npcTypeId: number, centre: Coordinate, ori: number, tick: number): NpcActor {
  const position = southWest(centre);
  return {
    id,
    kind: 'npc',
    npcTypeId,
    archetypeId: id.replace(/(_\d+){3}$/, ''),
    role: 'npc',
    size: AXE_SIZE,
    alive: true,
    position,
    previousPosition: [...position],
    facing: ori,
    lockedFacing: ori,
    vitals: { hp: 1, maxHp: 1 },
    history: new Map(),
    spawnTick: tick,
    // Clicks pass through to walking, as in game.
    untargetable: true,
    // Neither the boss nor the other axes are stopped by them.
    blocksNpcMovement: false,
    combat: {
      attackSpeed: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick: 0,
      targetId: null,
      lastAttackTick: null,
      animations: { idle: null, walk: null, run: null, attack: null, death: null },
    },
  };
}

const routeKey = (route: AxeRoute): string => `${route.tendril[0]}_${route.tendril[1]}`;

/** The Large Tendril (12225) on its ring tile. */
export function createTendril(route: AxeRoute, tick: number): NpcActor {
  return createAxeActor(
    `vardorvis_tendril_${tick}_${routeKey(route)}`,
    VARDORVIS_TENDRIL_NPC_ID,
    route.tendril,
    route.ori,
    tick,
  );
}

/** The axe left on the tendril's tile for the tick its travelling axe sets off (12229, recorded for one tick). */
export function createStaticAxe(route: AxeRoute, tick: number): NpcActor {
  return createAxeActor(
    `vardorvis_static_axe_${tick}_${routeKey(route)}`,
    VARDORVIS_STATIC_AXE_NPC_ID,
    route.tendril,
    route.ori,
    tick,
  );
}

/** The SW tile the travelling axe's model slides from on its spawn tick: `path[0]`, where every recorded spawn tick draws it. */
export function travellingAxeSlideStart(route: AxeRoute): Coordinate {
  return southWest(route.path[0]);
}

/** The travelling axe (12227), on its spawn tick's true tile `path[1]` (the recorded `npc_spawn` tile), sliding in from `path[0]`. */
export function createTravellingAxe(route: AxeRoute, tick: number): NpcActor {
  const axe = createAxeActor(
    `vardorvis_axe_${tick}_${routeKey(route)}`,
    VARDORVIS_TRAVELLING_AXE_NPC_ID,
    axeTrueTileAt(route, 0) as Coordinate,
    route.ori,
    tick,
  );
  axe.previousPosition = travellingAxeSlideStart(route);
  return axe;
}

/** The SW tiles the axe steps through on tick `ticksSinceAxe` after it spawned, to its true tile for that tick, for the movement request. */
export function axeStepPath(route: AxeRoute, ticksSinceAxe: number): Coordinate[] {
  const from = axeTrueTileAt(route, ticksSinceAxe - 1);
  const to = axeTrueTileAt(route, ticksSinceAxe);
  if (!from || !to) return [];
  const steps = Math.max(Math.abs(to[0] - from[0]), Math.abs(to[1] - from[1]));
  return Array.from({ length: steps }, (_, i) => {
    const t = (i + 1) / steps;
    return southWest([Math.round(from[0] + (to[0] - from[0]) * t), Math.round(from[1] + (to[1] - from[1]) * t)]);
  });
}
