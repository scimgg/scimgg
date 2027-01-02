import type { CombatStyle } from '../../../../types/attackStyles';
import type { Raid } from '../../../../types/raid';
import type { DamageType } from '../../../actors/types';
import type { AttackKind } from '../../../events/types';
import type { BurnSeverity, LayBurnStackInput } from '../../burnStacks';
import type { RequiredPieces } from '../wornPieces';

type SharedSpecialAttackEffect =
  | { readonly effect: 'weaken' }
  | { readonly effect: 'condemn' }
  | {
      effect: 'drain_defence';
      percent?: number; // e.g., 30 for DWH (30% of current defence)
      flat?: boolean; // true for BGS (drain by damage dealt — handled at resolution time)
      /**
       * What a flat drain could not take off Defence carries into the next stats, each reached only once
       * the last is at 0 (Warstrike).
       */
      readonly overflows?: true;
      /**
       * Refused while the target's Defence is already drained: Backstab "will only try to reduce it
       * if it's on (or above) its base level" (Mod Ash, cited on /w/Bone_dagger, rev 15320268).
       */
      readonly onlyFromBaseLevel?: true;
    }
  | {
      /**
       * Soul Rend: lowers the target's Magic Defence BONUS by the damage dealt, each hit on top of the
       * last. Not its Magic level: "This differs from the accursed sceptre, which drains the target's
       * Magic level" (/w/Eye_of_ayak, rev 15414522).
       */
      readonly effect: 'drain_magic_defence';
    }
  | {
      /**
       * Percent of the target's CURRENT Attack (/w/Shadow_spells), refused once Attack is already down.
       * The shadow ancient sceptre lowers Strength and Defence by the same percent, each judged on its
       * own: "if those levels have not already been drained" (/w/Shadow_ancient_sceptre, rev 15357837).
       */
      effect: 'drain_attack';
      percent: number;
      readonly alsoStrengthAndDefence?: true;
    }
  | {
      /**
       * Percent of the target's highest offensive stat, Attack and Strength together when they tie for
       * it. Carried by a target's first hit only: Shield Bash's "drain does not apply to the doubled
       * hit on the primary target" (/w/Dinh's_bulwark, rev 15445034).
       */
      effect: 'drain_highest_offensive';
      percent: number;
    }
  | {
      /** Poison at this severity, or venom from `VENOM_THRESHOLD` (`core/poison.ts`); its chance is rolled at launch. */
      effect: 'poison';
      severity: number;
      readonly chancePercent?: number;
    }
  | {
      effect: 'burn';
      /** Only honored when this stack starts a fresh cadence — see {@link LayBurnStackInput}. */
      firstPulseDelayTicks?: number;
      pulses: number;
      /** See {@link LayBurnStackInput}. */
      lifetimeTicks?: number;
      /** Decides which monsters resist it; NOT implied by the damage, which is `pulses` (/w/Burn). */
      severity: BurnSeverity;
      /**
       * Whole-percent chance the burn lands on a hitsplat, indexed by the swing's selected damage
       * branch. Burning barrage's chance rises the later its first accuracy roll succeeds, so the
       * chance cannot be a single number here and cannot be rolled inside the effect, which never
       * sees the branch. `launchPlayerAttack` resolves this to a landed/dropped effect per splat.
       */
      chancePercentByBranch?: readonly number[];
    };

export type SpecialAttackEffect =
  | SharedSpecialAttackEffect
  | {
      effect: 'bind';
      delayTicks?: number;
      durationTicks: number;
    }
  | {
      /**
       * Ice-spell freeze. Writes the same movement-lock window as `bind` but will NOT refresh or
       * extend a live one, so it cannot reuse `bind`'s merge: /w/Ice_spells refuses a freeze on an
       * already-frozen target outright. Freeze resistance is applied here, not in the spell data.
       * Applied at LAUNCH even when listed as a post-hit effect (see
       * `CombatSystem.applyFreezeAtLaunch`): the window opens the tick after the attack fires.
       */
      effect: 'freeze';
      durationTicks: number;
    }
  | {
      /**
       * Ends every bind on the target (`releaseNpcBinding`), an encounter's indefinite one included.
       * Break Shackles: "After dealing damage, the binding effects are removed from the target"
       * (/w/Special_attacks, rev 15410960), so it keeps the damaging-hit requirement.
       */
      readonly effect: 'release_binding';
    }
  | {
      /**
       * Lowers the target's DEFENCE by this fraction of its current MAGIC level, floored, on each
       * damaging hit (Division). Not a `drain_defence` option: that one reads the Defence level or
       * the damage, and this reads a different stat and leaves it alone.
       */
      effect: 'drain_defence_by_magic';
      readonly targetMagicLevelRatio: { readonly numerator: number; readonly denominator: number };
    };

/**
 * Recovery applied on the swing or cast tick, before the target's hitsplat.
 *
 * Toxic Siphon heals on t1088 with a splat on t1091 (`inferno-waves-69-zuk-packet-data.txt`,
 * L18647, L18748 and L18843). Healing Blade restores on t51 and t143 with splats one tick later
 * in `beeSgsRestorationCapture.ts`. Blood spell timing rests on the drain message and the Wiki,
 * as described in `resolveSpellLaunchHeal`.
 */
export interface LaunchHeal {
  readonly percentOfDamage: number;
  readonly minimumHeal: number;
  readonly prayer?: { readonly percentOfDamage: number; readonly minimumRestore: number };
}

/**
 * A special's hit profile in `playerAttackProfileSelection.ts`. `ordinaryWithModifiers` is the weapon's plain
 * attack; the rest are named for the special (or the weapon), or for what several share.
 */
export type SpecialAttackProfileKey =
  | 'ordinaryWithModifiers'
  | 'condemn'
  | 'voidwaker'
  | 'quarterAccuracy'
  | 'dragonDagger'
  | 'abyssalDagger'
  | 'dragonWarhammer'
  | 'bandosGodsword'
  | 'armadylGodsword'
  | 'saradominGodsword'
  | 'zamorakGodsword'
  | 'toxicBlowpipe'
  | 'eyeOfAyak'
  | 'zoryasFlow'
  | 'eviscerate'
  | 'flamesOfRalos'
  | 'brutalSwing'
  | 'burningBarrage'
  | 'sliceAndDice'
  | 'penance'
  | 'behead'
  | 'armadylEye'
  | 'evoke'
  | 'division'
  | 'backstab'
  | 'swarm'
  | 'snapshot'
  | 'descent'
  | 'sweep'
  | 'pulsate'
  | 'breakShackles'
  | 'shieldBash';

export interface SpecialAttackDef {
  /** Goes off on the special attack click itself, with no attack or target (`instantSpecial.ts`). */
  readonly instantEffect?: 'powerOfDeath' | 'tumekensLight';
  /** Prayer points an instant special spends; refused, spending nothing, with fewer. */
  readonly prayerCost?: number;
  /** An instant special refused, with a game message, unless the encounter is in this raid. */
  readonly raid?: Raid;
  /** Condemn always casts the built-in spell, including the autocast variant. */
  readonly poweredSpellWeaponId?: number;
  /** Energy cost in percent (e.g., 50 for 50%). Defaults to 50 in `PlayerAutoAttackSystem`. */
  energyCost?: number;

  /**
   * `monsters.json` attribute the target must carry, or the special is REFUSED outright:
   * no energy spent, no effects, and the swing resolves as an ordinary attack. Scorching
   * shackles is the case that pins the semantics — "Against non-demonic creatures, attempting
   * to use the special attack results in the message *Scorching shackles won't work against a
   * non-demon enemy*" (wiki, Scorching bow § Special attack).
   *
   * Enforced once, before the energy is spent, rather than inside each effect. Guarding the
   * effects instead still charges the player 25% for a swing that does nothing, which is what
   * the refusal message rules out.
   */
  targetAttribute?: string;

  /**
   * Items the player must wear, any one id per slot, or the special is REFUSED exactly as for
   * {@link targetAttribute}: no energy spent and an ordinary attack. Break Shackles needs the full
   * Blue Moon set (/w/Blue_Moon_spear § Special attack).
   */
  readonly requiredEquipment?: RequiredPieces;

  /**
   * The stance whose combat experience the special grants, replacing the selected style's. Break
   * Shackles "uses the Fend animation" yet "actually grants Strength experience" (/w/Blue_Moon_spear).
   */
  readonly experienceCombatStyle?: CombatStyle;

  /**
   * The weapon attack the special rides on; melee when absent. Any other attack, such as an
   * autocast with a melee special armed, and every manual spell, even with a magic special armed,
   * neither fires nor spends it, and it stays armed for the next attack of its type. Not the damage
   * type of its hits, which is {@link styleOverride}. Unused by
   * a {@link poweredSpellWeaponId} special, which casts its own spell in place of any attack.
   */
  readonly attackType?: DamageType;

  /** Attack speed override in ticks. */
  attackSpeedOverride?: number;

  styleOverride?: DamageType;

  /**
   * The target defence the special rolls against, when it is fixed. The attack roll still uses the
   * selected style's bonus and stance: "Special attacks almost always roll their accuracy alongside
   * whichever attack style the player has selected ... What these special attacks roll their
   * accuracy against ... is specific to the special attack" (/w/Special_attacks, rev 15350782,
   * whose per-special "Defence roll" row supplies each value). Omitted means the selected style's
   * defence, which the wiki lists as "Selected combat style" for e.g. Burning barrage.
   */
  defenceStyle?: 'melee_stab' | 'melee_slash' | 'melee_crush';

  attackKindOverride?: AttackKind;

  /**
   * The hits the special rolls, one of `playerAttackProfileSelection.ts`'s special profiles. Absent
   * means its damage is not modeled, and the theoretical DPS calls it unsupported.
   */
  readonly profile?: SpecialAttackProfileKey;

  /**
   * Ticks from the swing to the hitsplat, replacing the weapon's own timing: its projectile's, or a
   * melee weapon's next-tick hit. A spell's timing still wins, because a manual cast is not this
   * weapon's attack. Set it only where a capture shows the weapon's timing cannot produce the
   * observed landing at any parameters. Scorching shackles lands a tick after the same bow's
   * ordinary arrow does from the same tile, off a longer projectile flight. The elder maul's
   * Pulverize lands a tick after the maul's ordinary swing.
   */
  hitDelayTicks?: number;

  /** Effects applied only when the spec deals damage. */
  postHitEffects?: SpecialAttackEffect[];

  readonly launchHeal?: LaunchHeal;

  /**
   * Effects guaranteed when the spec is fired, whether or not it hits. Every one of them is
   * SCHEDULED at launch — see {@link NpcDebuffs.boundFromTick} for why a bind cannot ride the
   * pending hit. Keeping these separate from `postHitEffects` preserves Scorching shackles on
   * a miss.
   */
  onFireEffects?: SpecialAttackEffect[];

  animationId?: number;

  /** Player spotanim/graphic played with the spec (e.g. dragon claws 1171). undefined/-1 = none. */
  graphicId?: number;
  /** Height of {@link graphicId} above the player; 0 when omitted. */
  readonly graphicHeight?: number;
  /** Client cycles (30 per tick) from the swing to {@link graphicId}; 0 when omitted. */
  readonly graphicDelayCycles?: number;

  /**
   * Graphic played on the TARGET when the spec is fired, as the capture's NPC `spotanim` line gives it:
   * `delayCycles` in client cycles (30 per tick) and `height` above the actor.
   */
  readonly targetGraphic?: {
    readonly spotAnimId: number;
    /** Or `projectile_arrival`, when the packet delay tracks the special projectile's `endtime`. */
    readonly delayCycles: number | 'projectile_arrival';
    readonly height: number;
  };

  onKillEffect?: OnKillEffect;
}

/**
 * On-kill effects triggered when a special attack's hit, or a weapon passive's, is the killing blow.
 * These are checked when the pending hit resolves and the target dies.
 */
export interface OnKillEffect {
  refundSpecEnergy?: number;
  /**
   * Heals, up to `maxOverheal` above maximum, for prayer points: the Keris partisan of the sun's passive
   * (`kerisPartisanOfTheSun.ts`). Nothing is spent without the points or with nothing to heal.
   */
  readonly heal?: { readonly amount: number; readonly maxOverheal: number; readonly prayerCost: number };
  /**
   * Reduce the player's next attack delay by this many ticks (e.g., 3 for Purging Staff).
   * Not the same as the gap the player observes: `CombatSystem.reduceNextAttackTick` documents
   * why 3 off a 5-tick weapon yields a 3-tick gap, not 2.
   */
  reduceAttackDelayTicks?: number;
  /**
   * Spotanim played on the killed NPC, chosen by its size: entry `size - 1`, the last entry for
   * anything larger. The cache ships one variant per footprint.
   */
  targetGraphicBySize?: readonly number[];
}

/**
 * Registry of special attack definitions, keyed by weapon item ID.
 */
export type SpecialAttackRegistry = Readonly<Record<number, SpecialAttackDef>>;
