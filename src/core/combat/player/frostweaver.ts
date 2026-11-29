import type { NpcActor } from '../../actors/NpcActor';
import type { PlayerActor } from '../../actors/PlayerActor';
import { NO_ATTACK_RESOURCES } from '../attackResources';
import { chebyshevDistanceToRect, isInAttackRangeRaw, isUnderNpc } from '../distance';
import { calculateHitDelay } from '../hitDelay';
import { frostweaverChancePercent, wearsFullBlueMoonSet } from './blueMoonSet';
import { planFirstPartyPlayerAttack, resolveFirstPartyPlayerAttack } from './firstPartyPlayerAttack';
import type { PlayerAutoAttackDeps } from './PlayerAutoAttackSystem';
import { launchPlayerAttack } from './playerAttackLaunch';

/**
 * The bladed staff's Swipe, its Aggressive style. The Frostweaver hit is a Jab ("the Frostweaver hit
 * being Jab") that "count[s] toward Strength experience" (/w/Blue_Moon_armour § Strategy, rev
 * 15347382), so it rolls stab on the Aggressive stance and grants Strength experience.
 */
const FROSTWEAVER_STANCE_STYLE_INDEX = 1;

export interface FrostweaverCast {
  readonly player: PlayerActor;
  readonly target: NpcActor;
  readonly deps: PlayerAutoAttackDeps;
  readonly spellId: string | undefined;
  /** The cast passed its accuracy roll and the encounter let it land. */
  readonly castLanded: boolean;
  readonly outgoingDamageMultiplier: number;
  readonly random: () => number;
}

/**
 * Frostweaver (/w/Blue_Moon_armour § Set effect, rev 15347382): with the spear and the full set, a
 * successful Bind, Ice or Grasp cast has a chance of "a melee attack instantly, without any action
 * delays". Call it once a cast has launched. Simulator policies (docs/research/blue-moon-spear.md
 * § Frostweaver):
 *
 * - "Successfully casting" is a cast whose accuracy roll succeeds: the page's strategy counts "spells
 *   that land". The chance is drawn on every eligible cast, landed or not, so a cast's accuracy
 *   cannot shift the rolls after it.
 * - The attack is made on the cast's own tick, outside the attack cooldown, so the cast keeps its
 *   five-tick delay. It is the "automatically performed" attack, which "can hit targets across
 *   diagonal spaces and over small fences or walls": it needs the target within one tile, diagonals
 *   included, and ignores walls. Further away, the chance is spent and nothing happens.
 */
export function rollFrostweaverAfterCast(cast: FrostweaverCast): void {
  const { player, target, deps } = cast;
  if (!wearsFullBlueMoonSet(player.equipment)) return;
  const chancePercent = frostweaverChancePercent(cast.spellId);
  if (chancePercent === undefined) return;
  const triggered = cast.random() * 100 < chancePercent;
  if (!triggered || !cast.castLanded) return;
  if (
    !isInAttackRangeRaw(
      player.position[0],
      player.position[1],
      target.position[0],
      target.position[1],
      target.size,
      1,
      'diagonal',
    ) ||
    isUnderNpc(player.position, target.position, target.size)
  ) {
    return;
  }

  const distance = chebyshevDistanceToRect(
    player.position[0],
    player.position[1],
    target.position[0],
    target.position[1],
    target.size,
  );
  const delivery = {
    style: 'melee',
    attackKind: 'melee_stab',
    impactDelayTicks: calculateHitDelay('melee', distance),
  } as const;
  const plan = planFirstPartyPlayerAttack(
    {
      player: { ...player, selectedAttackStyleIndex: FROSTWEAVER_STANCE_STYLE_INDEX },
      target,
      formulaStyle: 'melee_stab',
      resources: NO_ATTACK_RESOURCES,
      attackSpeedTicks: player.equipmentStats.attackSpeed,
      delivery,
      application: { outgoingDamageMultiplier: cast.outgoingDamageMultiplier, specialAttackDamageMultiplier: 1 },
      manualCast: false,
      isSpecialAttack: false,
      standardAccuracyMode: 'single_roll',
      ...(deps.encounterRules === undefined ? {} : { encounterRules: deps.encounterRules }),
      encounterContext: { tick: deps.world.tick, player, world: deps.world },
      ...(deps.lookupItemStats === undefined ? {} : { lookupItemStats: deps.lookupItemStats }),
      targetDistance: distance,
    },
    // The cast before it already had any one-shot guaranteed maximum.
    { consumeGuaranteedMaximum: false },
  );
  if (plan === null || plan.kind === 'unsupported') return;
  const result = resolveFirstPartyPlayerAttack(plan, cast.random);
  launchPlayerAttack({
    player,
    target,
    deps,
    hits: result.hits,
    expectedHit: result.expectedHit,
    formulaStyle: 'melee_stab',
    styleIndex: FROSTWEAVER_STANCE_STYLE_INDEX,
    finalStyle: 'melee',
    finalSpeed: player.equipmentStats.attackSpeed,
    resources: NO_ATTACK_RESOURCES,
    conflictionAttack: null,
    spellId: undefined,
    manualCast: false,
    isSpecialAttack: false,
    specialAttackDef: undefined,
    outgoingDamageMultiplier: cast.outgoingDamageMultiplier,
    specialAttackDamageMultiplier: 1,
    selectedBranchIndex: result.selectedBranchIndex,
    outsideCooldown: true,
  });
}
