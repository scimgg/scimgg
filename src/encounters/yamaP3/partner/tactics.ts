import type { DamageValue } from '../../../core/combat/damageCalculation';
import type { CombatPlan } from '../../../core/partners/controller';
import type { MovementPlan } from '../../../core/partners/movement';
import type { OptionSpecs, OptionsOf, ParamSpecs, ParamsOf } from '../../../core/partners/params';
import type { PartnerNpc, Tile } from '../../../core/partners/view';
import type { PlayableAction } from '../../../core/playerInput';
import { getSpellCastInfo, SPELL_CAST_SPEED } from '../../../data/spellCatalog';
import { planYamaSwing, YAMA_ACTOR_ID } from '../../../npcs/yama/yama';
import { PrayerType } from '../../../types/simulation';
import { FIREBALL_EXPLOSION_OFFSET, getYamaBeatInfo, YAMA_START_POS } from '../constants';
import { resolveEncounterConfig } from '../contractConfig';
import { fireballSetOutcome, shadowWaveImmunityTickAfter } from '../fireball';
import { yamaStepsFrom } from '../pursuit';
import { isWaveTile } from '../waves';
import type { AimedCrash, YamaPartnerView } from './view';

/** What every way of fighting Yama shares: his prayers, his ground and Mark of Darkness. */

const PROTECTION = { magic: PrayerType.ProtectMagic, range: PrayerType.ProtectRange } as const;

const BASE = resolveEncounterConfig();
const most = (damage: DamageValue): number => (typeof damage === 'number' ? damage : damage[1]);
const WORST = {
  wave: most(BASE.waves.damage),
  crash: most(BASE.fireballs.damage),
  melee: most(BASE.autoAttacks.meleeDamage),
};

/** Recast with a little left, so it never lapses between a hit on a flare leaving and the next. */
const MARK_RECAST_TICKS = 5;

/** The Yama sets preselect no spell; their Arceuus rune pouch holds the runes for this one. */
export const YAMA_SPELL = 'Dark Demonbane';
const CAST_TRAVEL_TICKS = getSpellCastInfo(YAMA_SPELL)?.fixedHitDelay ?? 0;

export const FLARE_PARAMS = {
  flareSpareTicks: {
    default: 10,
    min: 1,
    max: 10,
    about:
      'Leave Yama for the void flares once one more cast at him would land the last flare cast fewer than this many ticks before the first explodes. At the maximum, as soon as they can be clicked.',
  },
} as const satisfies ParamSpecs;

export const YAMA_OPTIONS = {
  /** An explosion hurts both characters and heals Yama, so someone has to. */
  clearsFlares: {
    label: 'Clears Void Flares',
    default: true,
  },
} as const satisfies OptionSpecs;

/**
 * The part of a role's plan that does not depend on how it fights, on the user's options. All that
 * {@link YAMA_OPTIONS} change is decided here: a new choice both roles offer is an entry there and its effect here.
 */
export function yamaPlan(
  params: ParamsOf<typeof FLARE_PARAMS> & { readonly homeX: number; readonly homeY: number },
  { clearsFlares }: OptionsOf<typeof YAMA_OPTIONS>,
) {
  return {
    target: (view) => ((clearsFlares ? flareToCast(view, params) : null) ?? yamaIn(view))?.id ?? null,
    protect: protectFromYama,
    movement: (view) => yamaGround(view, [params.homeX, params.homeY]),
  } satisfies CombatPlan<YamaPartnerView>;
}

export function yamaIn(view: YamaPartnerView): PartnerNpc | null {
  return view.npcs.find((npc) => npc.id === YAMA_ACTOR_ID && npc.clickable) ?? null;
}

export const markTicksLeft = (view: YamaPartnerView): number => view.self.timers.markOfDarknessActiveTicks;

/**
 * The flare to cast at now, or null while Yama can still be attacked first. Flares always take a hit's
 * maximum, which for this spell kills one outright in the staff, occult and gauntlets with Mark of Darkness
 * up. So one with a cast already on its way needs no other, and one that survives comes back in.
 *
 * The first to explode comes first. Two that explode together are shared out, one each by place in the
 * fight, so two players who choose at the same moment do not both cast at one. Whoever is done with their
 * own takes what is left.
 */
export function flareToCast(
  view: YamaPartnerView,
  { flareSpareTicks }: ParamsOf<typeof FLARE_PARAMS>,
): PartnerNpc | null {
  const { self, tick } = view;
  const left = view.flares.filter(
    (flare) =>
      !(markTicksLeft(view) > 0 && self.inFlight.some(({ targetId }) => targetId === flare.id)) &&
      // Someone else's hit may not kill it, so it is left to them only while there is time to see.
      !(flare.othersLand !== null && flare.othersLand + SPELL_CAST_SPEED + CAST_TRAVEL_TICKS < flare.detonates),
  );
  if (left.length === 0) return null;
  const detonates = Math.min(...left.map((flare) => flare.detonates));
  const lastLandsAfterYama =
    Math.max(tick + 1, self.nextAttackTick) + left.length * SPELL_CAST_SPEED + CAST_TRAVEL_TICKS;
  if (detonates - lastLandsAfterYama >= flareSpareTicks) return null;
  const together = view.flares.filter((flare) => flare.detonates === detonates);
  const players = [self.id, ...view.party.map(({ id }) => id)].sort();
  const isOwn = (flare: PartnerNpc) =>
    together.findIndex(({ id }) => id === flare.id) % players.length === players.indexOf(self.id);
  const next = left.filter((flare) => flare.detonates === detonates);
  return next.find(isOwn) ?? next[0];
}

export function markOfDarkness(view: YamaPartnerView): PlayableAction[] {
  const due = markTicksLeft(view) <= MARK_RECAST_TICKS && view.self.timers.markOfDarknessCooldownTicks === 0;
  return due ? [{ type: 'castMarkOfDarkness' }] : [];
}

/** His cast's prayer from the tick he starts it; his axe's once this character has drawn it; else no change. */
function protectFromYama(view: YamaPartnerView): PrayerType | null {
  const yama = yamaIn(view);
  if (yama !== null && drawsAxe(view, view.tick, view.self.tile, () => [yama.tile])) return PrayerType.ProtectMelee;
  return view.cast === null ? view.self.protection : PROTECTION[view.cast.style];
}

/**
 * Whether being on `tile` as `tick` ends draws his axe from any tile of `yamaAt`. Asked as if this character
 * were alone: someone else beside him may take the swing instead, but nobody can know they will still be there.
 */
function drawsAxe(view: YamaPartnerView, tick: number, tile: Tile, yamaAt: (tick: number) => readonly Tile[]): boolean {
  return (
    view.axe &&
    getYamaBeatInfo(tick, view.attackPattern).isBeat &&
    yamaAt(tick).some((yama) => planYamaSwing([{ id: view.self.id, tile }], null, yama).length > 0)
  );
}

/**
 * How many steps he may take any way at all, after a player who moved, past the one that is known. From beside
 * him there is always time to run once a step shows. From under him there is not, and this is what tells the
 * search so while it can still get out.
 */
const UNKNOWN_STEPS = 2;

/**
 * Where Yama will be as each tick ends. Held in place, where he is. Freed, he steps before the players do, after
 * the tile the one he faces held a tick earlier, so his next step is known now, or every tile a roll may pick is.
 */
function yamaMoves(view: YamaPartnerView): {
  /** With the one he faces taken to stay. */
  readonly expected: (tick: number) => Tile;
  /** Every tile he may be on, for keeping clear of him. */
  readonly possible: (tick: number) => readonly Tile[];
} {
  const now = yamaIn(view)?.tile ?? YAMA_START_POS;
  const { pursues } = view;
  if (pursues === null) return { expected: () => now, possible: () => [now] };
  const after = ([x, y]: Tile) => yamaStepsFrom([x, y], [pursues[0], pursues[1]]);
  // One for each way his next step can go, each followed from there.
  const tracks = after(now).map((next): Tile[] => [now, next]);
  const along = (track: Tile[], steps: number): Tile => {
    while (track.length <= steps) track.push(after(track[track.length - 1])[0]);
    return track[steps];
  };
  const seen = new Map<number, readonly Tile[]>();
  return {
    expected: (tick) => along(tracks[0], tick - view.tick),
    possible: (tick) => {
      const steps = tick - view.tick;
      const known = seen.get(steps);
      if (known !== undefined) return known;
      const unknown = Math.max(0, Math.min(UNKNOWN_STEPS, steps - 1));
      const around = Array.from({ length: 2 * unknown + 1 }, (_, index) => index - unknown);
      const tiles = tracks.flatMap((track) => {
        const [x, y] = along(track, steps - unknown);
        return around.flatMap((dx) => around.map((dy): Tile => [x + dx, y + dy]));
      });
      // A freeze, or a special that missed, holds him where he is.
      const distinct = [...new Map([now, ...tiles].map((tile) => [tile.join(), tile])).values()];
      seen.set(steps, distinct);
      return distinct;
    },
  };
}

/**
 * The fight's ground as its own rules resolve it: shadow waves, Shadow Crash with its perfect dodge, and
 * Yama's axe. `home` is where to stand when nothing else decides, with him where the phase starts him: it
 * goes where he goes.
 */
export function yamaGround(view: YamaPartnerView, home: Tile): MovementPlan {
  const yama = yamaIn(view);
  const yamaIs = yamaMoves(view);
  const [yamaX, yamaY] = yamaIs.expected(view.tick + 1);
  const homeX = home[0] + yamaX - YAMA_START_POS[0];
  const homeY = home[1] + yamaY - YAMA_START_POS[1];
  const sets = (heldAfter: (tick: number) => Tile, tick: number): readonly AimedCrash[] => [
    ...view.crashes,
    ...view.crashesToCome
      .filter(({ startTick }) => startTick <= tick)
      .map((set): AimedCrash => {
        const [x, y] = heldAfter(set.startTick - 1);
        return { ...set, center: [x, y] };
      }),
  ];
  /** Mark is read before the tick's timers run. */
  const isMarked = (tick: number): boolean => markTicksLeft(view) > tick - 1 - view.tick;
  const perfectDodge = (tick: number, held: Tile, heldAfter: (tick: number) => Tile): boolean =>
    isMarked(tick) && sets(heldAfter, tick).some((set) => fireballSetOutcome(set, tick, held) === 'perfect-dodge');
  const wavesSpared = (tick: number, heldAfter: (tick: number) => Tile): boolean =>
    tick === view.wavesSparedOn ||
    (tick - 2 >= view.tick &&
      tick === shadowWaveImmunityTickAfter(tick - 1) &&
      perfectDodge(tick - 1, heldAfter(tick - 2), heldAfter));

  return {
    aimedAfter: [
      // What each set still to come is aimed at, and the tile whose perfect dodge spares the next tick's waves.
      ...view.crashesToCome.map(({ startTick }) => startTick - 1),
      ...[...view.crashes, ...view.crashesToCome].map(({ startTick }) => startTick + FIREBALL_EXPLOSION_OFFSET - 1),
    ],
    outcome: (tick, held, { heldAfter }) => {
      let hits = 0;
      let maxDamage = 0;
      const hit = (damage: number) => {
        hits += 1;
        maxDamage += damage;
      };
      if (view.waves !== null && isWaveTile(held[0], held[1], tick, view.waves) && !wavesSpared(tick, heldAfter)) {
        hit(WORST.wave);
      }
      let dodged = false;
      for (const set of sets(heldAfter, tick)) {
        const outcome = fireballSetOutcome(set, tick, held);
        if (outcome === 'impact' || outcome === 'explosion') hit(WORST.crash);
        else if (outcome === 'perfect-dodge') dodged = true;
      }
      if (yama !== null && drawsAxe(view, tick - 1, held, yamaIs.possible)) hit(WORST.melee);
      return { hits, maxDamage, attackSpeedup: dodged && isMarked(tick) ? 1 : 0 };
    },
    npcAt: (npc, tick) => (npc.id === YAMA_ACTOR_ID ? yamaIs.expected(tick) : npc.tile),
    distaste: ([x, y]) => Math.max(Math.abs(x - homeX), Math.abs(y - homeY)),
  };
}
