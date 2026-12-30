import type { NpcActor } from '../../core/actors/NpcActor';
import type { PlayerActor } from '../../core/actors/PlayerActor';
import { resolveAttackRequest } from '../../core/combat/npcAttackRequest';
import { emitEncounterVisual } from '../../core/events/encounterVisual';
import { canReceiveNewAttack } from '../../core/npcDeath';
import { createNpcDefinition } from '../../core/npcs';
import type { NpcDefinitionContext } from '../../core/npcs/types';
import type { Coordinate } from '../../types/simulation';
import { actorVisualTarget } from '../projectileCue';
import { BABA_PHANTOM_FACING, createWardensPresence, ZEBAK_PHANTOM_FACING } from './actors';
import {
  BABA_FAST_ROCK_IMPACT_TICKS,
  BABA_PHANTOM_NPC_ID,
  BABA_ROCK_DELAY_CYCLES,
  BABA_ROCK_IMPACT_TICKS,
  PHANTOM_SIZE,
  WARDENS_PHANTOM_SPOTANIMS,
  ZEBAK_BASE_MAX_HIT,
  ZEBAK_FAST_SHOT_LEVEL,
  ZEBAK_FAST_SHOT_TIMING,
  ZEBAK_PHANTOM_NPC_ID,
  ZEBAK_SECOND_GRAPHIC_LEVEL,
  ZEBAK_SHOT,
  ZEBAK_SHOT_TIMING,
  ZEBAK_SPLIT,
  ZEBAK_STYLE_CHANGE_CHANCES,
} from './constants';
import { scaleRaidDamage, zebakFormulaStats } from './raidScaling';

type ZebakStyle = 'magic' | 'range';
/** The style of his last attack and how many he has made in it without changing. */
export type ZebakPhantomState = { streak: { readonly style: ZebakStyle; readonly attacks: number } | null };
export type BabaPhantomState = Record<string, never>;

export type PhantomConfig = {
  /** False once the fight is over. */
  readonly attacksEnabled: () => boolean;
  /** False while the player has this phantom switched off: its turns pass unused, so it keeps its cadence. */
  readonly switchedOn: () => boolean;
  /** Ticks between this phantom's attacks. */
  readonly attackInterval: () => number;
};

export type ZebakPhantomConfig = PhantomConfig & {
  readonly raidLevel: () => number;
  /** The Path of Crondis level, 0 to 6. */
  readonly pathLevel: () => number;
};
export type BabaPhantomConfig = PhantomConfig & {
  /** Insanity's rock, which falls faster. */
  readonly fastRocks: () => boolean;
  /** Receives each rock as it is thrown: the encounter owns the floor and what lands on it. */
  readonly onRockThrown: (tile: Coordinate, landTick: number) => void;
};

/** The player to attack this tick, with the phantom's clock moved on, or null when it does not act. */
function takeTurn(actor: NpcActor, config: PhantomConfig, context: NpcDefinitionContext) {
  if (!config.attacksEnabled() || context.tick < actor.combat.nextActionTick) return null;
  const player = context.world.getPlayer();
  if (!player || !canReceiveNewAttack(player)) return null;
  const interval = config.attackInterval();
  actor.combat.attackSpeed = interval;
  actor.combat.nextActionTick = context.tick + interval;
  if (!config.switchedOn()) return null;
  actor.combat.lastAttackTick = context.tick;
  return player;
}

/**
 * Zebak's phantom: a magic or ranged shot that bursts over the floor and splits onto the player. He
 * mostly keeps his style, less so the longer he has (`ZEBAK_STYLE_CHANGE_CHANCES`). The shot rolls to hit
 * against Defence, then evenly from 0 to its maximum. The prayer that counts is the one up as the hit's
 * tick starts, before that tick's own clicks; the right one stops the whole hit.
 */
export const zebakPhantomDefinition = createNpcDefinition<ZebakPhantomState, ZebakPhantomConfig>({
  id: 'wardens-zebak-phantom',
  move: false,
  tick: ({ actor, config, context }) => {
    const player = takeTurn(actor, config, context);
    if (!player) return { environmentalDamages: [] };
    const streak = nextZebakStreak(actor.state.streak, context.random);
    actor.state.streak = streak;
    const magic = streak.style === 'magic';
    const pathLevel = config.pathLevel();
    const timing = pathLevel >= ZEBAK_FAST_SHOT_LEVEL ? ZEBAK_FAST_SHOT_TIMING : ZEBAK_SHOT_TIMING;
    const attack = resolveAttackRequest({
      attacker: actor,
      target: player,
      plan: {
        formulaStyle: magic ? 'magic' : 'ranged',
        damageType: streak.style,
        attackKind: magic ? 'magic_water' : 'range_arrow',
        impactDelayTicks: timing.impactTicks,
        maxHit: scaleRaidDamage(ZEBAK_BASE_MAX_HIT, config.raidLevel(), pathLevel),
        prayerCheckAt: 'impact-start',
        sourceDeathPolicy: 'cancel-before-impact',
      },
      random: context.random,
    });
    if (!attack) return { environmentalDamages: [] };
    emitZebakShot(context, actor, player, { magic, secondGraphic: pathLevel >= ZEBAK_SECOND_GRAPHIC_LEVEL, timing });
    return { environmentalDamages: [], npcAttacks: [attack] };
  },
});

type ZebakShot = {
  readonly magic: boolean;
  readonly secondGraphic: boolean;
  readonly timing: typeof ZEBAK_SHOT_TIMING | typeof ZEBAK_FAST_SHOT_TIMING;
};

function emitZebakShot(
  context: NpcDefinitionContext,
  actor: NpcActor,
  player: PlayerActor,
  { magic, secondGraphic, timing }: ZebakShot,
): void {
  const spots = WARDENS_PHANTOM_SPOTANIMS;
  const splits = spots.zebakRangedSplits;
  const center = ([x, y]: readonly [number, number]): Coordinate => [x + 0.5, y + 0.5];
  const { burstCycles } = timing;
  const arrivalCycles = burstCycles + timing.splitCycles;
  const magicShot = secondGraphic ? spots.zebakMagicSecond : spots.zebakMagic;
  const rangedShot = secondGraphic ? spots.zebakRangedSecond : spots.zebakRanged;
  emitEncounterVisual(context.tickEvents, {
    animations: [{ actorId: actor.id, clipId: 'attack', delayCycles: 0 }],
    projectiles: [
      {
        spotAnimId: magic ? magicShot : rangedShot,
        sourcePosition: center(ZEBAK_SHOT.from),
        target: { kind: 'tile', position: [...ZEBAK_SHOT.to] },
        startDelayCycles: ZEBAK_SHOT.startCycles,
        endDelayCycles: burstCycles,
        slope: ZEBAK_SHOT.slope,
        startOffset: 0,
        startHeight: ZEBAK_SHOT.startHeight,
        endHeight: ZEBAK_SHOT.burstHeight,
      },
      {
        spotAnimId: magic ? spots.zebakMagicSplit : splits[Math.floor(context.random() * splits.length)]!,
        sourcePosition: center(ZEBAK_SHOT.to),
        target: actorVisualTarget(player),
        startDelayCycles: burstCycles,
        endDelayCycles: arrivalCycles,
        slope: ZEBAK_SPLIT.slope,
        startOffset: 0,
        startHeight: ZEBAK_SHOT.burstHeight,
        endHeight: ZEBAK_SPLIT.endHeight,
      },
    ],
    graphics: [
      {
        spotAnimId: magic ? spots.zebakMagicBurst : spots.zebakRangedBurst,
        target: { kind: 'tile', position: [...ZEBAK_SHOT.to] },
        delayCycles: burstCycles,
        height: ZEBAK_SHOT.burstHeight,
      },
      {
        spotAnimId: magic ? spots.zebakMagicImpact : spots.zebakRangedImpact,
        target: { kind: 'attached', actorId: player.id },
        delayCycles: arrivalCycles,
        height: ZEBAK_SPLIT.endHeight,
      },
    ],
  });
}

function nextZebakStreak(last: ZebakPhantomState['streak'], random: () => number) {
  if (last === null) return { style: random() < 0.5 ? 'magic' : 'range', attacks: 1 } as const;
  const chances = ZEBAK_STYLE_CHANGE_CHANCES;
  if (random() >= chances[Math.min(last.attacks, chances.length) - 1]!) return { ...last, attacks: last.attacks + 1 };
  return { style: last.style === 'magic' ? 'range' : 'magic', attacks: 1 } as const;
}

/** Ba-Ba's phantom: a rock onto the tile the player began the tick on, though the floor may have moved them off it. */
export const babaPhantomDefinition = createNpcDefinition<BabaPhantomState, BabaPhantomConfig>({
  id: 'wardens-baba-phantom',
  move: false,
  tick: ({ actor, config, context }) => {
    const player = takeTurn(actor, config, context);
    if (!player) return { environmentalDamages: [] };
    const tile: Coordinate = [...(player.history.get(context.tick - 1) ?? player.position)];
    const fast = config.fastRocks();
    config.onRockThrown(tile, context.tick + (fast ? BABA_FAST_ROCK_IMPACT_TICKS : BABA_ROCK_IMPACT_TICKS));
    emitEncounterVisual(context.tickEvents, {
      animations: [{ actorId: actor.id, clipId: 'attack', delayCycles: 0 }],
      projectiles: [],
      graphics: [
        {
          spotAnimId: fast ? WARDENS_PHANTOM_SPOTANIMS.babaFastRock : WARDENS_PHANTOM_SPOTANIMS.babaRock,
          target: { kind: 'tile', position: tile },
          delayCycles: BABA_ROCK_DELAY_CYCLES,
          height: 0,
        },
      ],
    });
    return { environmentalDamages: [] };
  },
});

type PhantomPlacement = {
  readonly id: string;
  readonly position: Coordinate;
  readonly spawnTick: number;
  readonly firstAttackTick: number;
};

function createPhantomBase(
  npcTypeId: number,
  facing: number,
  { firstAttackTick, ...placement }: PhantomPlacement,
): NpcActor {
  const actor = createWardensPresence({ ...placement, npcTypeId, size: PHANTOM_SIZE, facing });
  actor.combat.nextActionTick = firstAttackTick;
  return actor;
}

export function createZebakPhantom({ raidLevel, ...placement }: PhantomPlacement & { raidLevel: number }): NpcActor {
  const base = createPhantomBase(ZEBAK_PHANTOM_NPC_ID, ZEBAK_PHANTOM_FACING, placement);
  return zebakPhantomDefinition.createActor({ ...base, formulaStats: zebakFormulaStats(raidLevel) }, { streak: null });
}

export function createBabaPhantom(placement: PhantomPlacement): NpcActor {
  return babaPhantomDefinition.createActor(createPhantomBase(BABA_PHANTOM_NPC_ID, BABA_PHANTOM_FACING, placement), {});
}
