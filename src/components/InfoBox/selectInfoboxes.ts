import { VENOM_IMMUNITY_CUTOFF } from '../../core/poison';
import { INFOBOX_ITEM_IDS } from '../../data/infoboxItemIds';
import { encounterInfobox } from '../../encounters/practiceChrome';
import {
  type CombatTimers,
  POISON_TICK_INTERVAL,
  RAID_SUPPLY_EFFECT_TYPES,
  type RaidSupplyEffectType,
} from '../../types/playerState';
import type { SimulationState } from '../../types/simulation';
import { SPELLBOOK_DISPLAY_NAMES } from '../../types/spellbook';
import {
  resolveTickColor,
  type TickColorOverrides,
  type TickCounterNumber,
  tickCounterNumber,
} from '../../util/tickColor';
import type { InfoBoxData } from './infoboxTypes';
import { formatTicksToClock } from './timerFormat';

export interface InfoBoxSettings {
  showTickCounterInfobox?: boolean;
  tickCounterMax?: number;
  /** The tick the count shows as 1. */
  tickCounterOrigin?: number;
  tickCounterColors?: TickColorOverrides;
  /** Shown in place of the cycle: a lesson's own count. */
  tickCounterNumber?: TickCounterNumber;
  /** Visual: whether the outline is drawn on ALL infobox text (used when enabled). */
  infoboxTextOutlineEnabled?: boolean;
  /** Visual: outline color applied to ALL infobox text (not selection). */
  infoboxTextOutlineColor?: string;
}

const STAT_CONFIG: Record<string, { id: string; name: string; spriteUrl: string }> = {
  attack: { id: 'stat-attack', name: 'Attack', spriteUrl: '/assets/ui/skill-attack.png' },
  strength: { id: 'stat-strength', name: 'Strength', spriteUrl: '/assets/ui/skill-strength.png' },
  defence: { id: 'stat-defence', name: 'Defence', spriteUrl: '/assets/ui/skill-defence.png' },
  ranged: { id: 'stat-ranged', name: 'Ranged', spriteUrl: '/assets/ui/skill-ranged.png' },
  magic: { id: 'stat-magic', name: 'Magic', spriteUrl: '/assets/ui/skill-magic.png' },
};

const RAID_SUPPLY_BOXES: Readonly<
  Record<
    RaidSupplyEffectType,
    { readonly id: string; readonly itemId: number; readonly name: string; readonly does: string }
  >
> = {
  liquid_adrenaline: {
    id: 'liquid-adrenaline',
    itemId: INFOBOX_ITEM_IDS.liquidAdrenaline,
    name: 'Liquid adrenaline',
    does: 'Special attacks cost half',
  },
  smelling_salts: {
    id: 'smelling-salts',
    itemId: INFOBOX_ITEM_IDS.smellingSalts,
    name: 'Smelling salts',
    does: 'Boosting combat stats',
  },
  silk_dressing: {
    id: 'silk-dressing',
    itemId: INFOBOX_ITEM_IDS.silkDressing,
    name: 'Silk dressing',
    does: 'Healing over time',
  },
  blessed_crystal_scarab: {
    id: 'blessed-crystal-scarab',
    itemId: INFOBOX_ITEM_IDS.blessedCrystalScarab,
    name: 'Blessed crystal scarab',
    does: 'Restoring prayer',
  },
};

/** Ticks left on the saturated heart's Magic decay lock. */
function saturatedHeartTicksRemaining(timers: CombatTimers): number {
  const lock = timers.statDecayLocks.magic;
  return lock?.source === 'saturated_heart' ? lock.ticksRemaining : 0;
}

export function selectInfoboxes(state: SimulationState, settings?: InfoBoxSettings): InfoBoxData[] {
  const infoboxes: InfoBoxData[] = [];

  // The encounter's own run state leads: it is the only tile here that says where the fight is,
  // and first is also the cell the Mobile buff bar never drops when the strip overflows.
  const encounterTile = encounterInfobox(state.encounter);
  if (encounterTile) infoboxes.push(encounterTile);

  const showTickCounterInfobox = settings?.showTickCounterInfobox ?? true;
  const tickCounterMax = settings?.tickCounterMax ?? 4;

  if (showTickCounterInfobox && tickCounterMax > 0) {
    const { value, max } = tickCounterNumber(
      state.currentTick,
      tickCounterMax,
      settings?.tickCounterOrigin,
      settings?.tickCounterNumber,
    );
    infoboxes.push({
      id: 'tick-counter',
      spriteUrl: '',
      // The box stays while there is no number, so the boxes after it never move.
      text: value === null ? '-' : value.toString(),
      textColor: value === null ? undefined : resolveTickColor(value, max, settings?.tickCounterColors),
      tooltipTitle: 'Tick Counter',
      tooltipDetail: value === null ? 'Not counting right now' : `Tick ${value} of ${max}`,
    });
  }

  const overloadTicksRemaining = state.overloadTicksRemaining ?? 0;

  if (overloadTicksRemaining > 0) {
    const overloadTimeText = formatTicksToClock(overloadTicksRemaining);
    infoboxes.push({
      id: 'overload-plus',
      itemId: INFOBOX_ITEM_IDS.overloadPlus,
      text: overloadTimeText,
      ticksRemaining: overloadTicksRemaining,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Overload (+)',
      tooltipDetail: `Combat stats boosted (${overloadTimeText} remaining)`,
    });
  }

  const prayerEnhanceTicksRemaining = state.prayerEnhanceTicksRemaining ?? 0;

  if (prayerEnhanceTicksRemaining > 0) {
    const prayerEnhanceTimeText = formatTicksToClock(prayerEnhanceTicksRemaining);
    infoboxes.push({
      id: 'prayer-enhance-plus',
      itemId: INFOBOX_ITEM_IDS.prayerEnhancePlus,
      text: prayerEnhanceTimeText,
      ticksRemaining: prayerEnhanceTicksRemaining,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Prayer enhance (+)',
      tooltipDetail: `Restoring prayer (${prayerEnhanceTimeText} remaining)`,
    });
  }

  for (const type of RAID_SUPPLY_EFFECT_TYPES) {
    const supplyTicks = state.raidSupplyTicksRemaining?.[type] ?? 0;
    if (supplyTicks <= 0) continue;
    const box = RAID_SUPPLY_BOXES[type];
    const supplyTimeText = formatTicksToClock(supplyTicks);
    infoboxes.push({
      id: box.id,
      itemId: box.itemId,
      text: supplyTimeText,
      ticksRemaining: supplyTicks,
      sampledAtTick: state.currentTick,
      tooltipTitle: box.name,
      tooltipDetail: `${box.does} (${supplyTimeText} remaining)`,
    });
  }

  const ticksRemaining = saturatedHeartTicksRemaining(state.combatTimers);

  if (ticksRemaining > 0) {
    const timeText = formatTicksToClock(ticksRemaining);
    // The live boost, not the heart's formula: drains and restores since the heart change it.
    const magicBoost = state.stats.magic.current - state.stats.magic.max;

    infoboxes.push({
      id: 'saturated-heart',
      itemId: INFOBOX_ITEM_IDS.saturatedHeart,
      text: timeText,
      ticksRemaining,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Saturated heart',
      tooltipDetail: magicBoost > 0 ? `Magic +${magicBoost} (${timeText} remaining)` : `${timeText} remaining`,
    });
  }

  const modTicksRemaining = state.markOfDarknessTicksRemaining;

  if (modTicksRemaining > 0) {
    const modTimeText = formatTicksToClock(modTicksRemaining);

    infoboxes.push({
      id: 'mark-of-darkness',
      spriteUrl: '/assets/ui/packs/pack-vanilla/spells/arceuus_spell/mark_of_darkness.png',
      text: modTimeText,
      ticksRemaining: modTicksRemaining,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Mark of Darkness',
      tooltipDetail: `Demonbane bonus active (${modTimeText} remaining)`,
    });
  }

  // Death Charge shows as TWO boxes, because the two numbers a player acts on are never the same
  // number. While the cast is live what matters is how many kills it will still pay out on; once
  // it is spent or expired what matters is when it can be recast. Splitting them also stops the
  // common case rendering two identical countdowns: the window and the cooldown are both 100 ticks
  // and start on the same tick, so they only diverge after the procs are used.
  const deathChargeActive = state.combatTimers.deathChargeActiveTicks;
  const deathChargeCooldown = state.combatTimers.deathChargeCooldownTicks;

  if (deathChargeActive > 0) {
    const charges = state.combatTimers.deathChargeProcsRemaining;
    const windowText = formatTicksToClock(deathChargeActive);
    infoboxes.push({
      id: 'death-charge',
      spriteUrl: '/assets/ui/packs/pack-vanilla/spells/arceuus_spell/death_charge.png',
      // A count, not a countdown, so `ticksRemaining` is deliberately unset — setting it makes the
      // tile render the interpolated timer INSTEAD of this text.
      text: charges.toString(),
      ...(charges > 1 ? { tone: 'boost' as const } : {}),
      tooltipTitle: 'Death Charge',
      tooltipDetail: `${charges} ${charges === 1 ? 'kill' : 'kills'} left to restore 15% special attack (${windowText} remaining)`,
    });
  }

  if (deathChargeCooldown > 0 && deathChargeActive === 0) {
    const cooldownText = formatTicksToClock(deathChargeCooldown);
    infoboxes.push({
      id: 'death-charge-cooldown',
      spriteUrl: '/assets/ui/packs/pack-vanilla/spells/arceuus_spell/death_charge_disabled.png',
      text: cooldownText,
      ticksRemaining: deathChargeCooldown,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Death Charge',
      tooltipDetail: `Can be recast in ${cooldownText}`,
    });
  }

  // Two boxes that can show together, as RuneLite's timers plugin has them (`TimersAndBuffsPlugin`,
  // VENGEANCE_ACTIVE and VENGEANCE): an unspent cast outlives its cooldown. It draws the live cast with the
  // Vengeance Other icon (`GameCounter.VENGEANCE_ACTIVE`).
  if (state.combatTimers.vengeanceActive) {
    infoboxes.push({
      id: 'vengeance',
      spriteUrl: '/assets/ui/packs/pack-vanilla/spells/lunar_spell/vengeance_other.png',
      text: '1',
      tooltipTitle: 'Vengeance',
      tooltipDetail: 'The next hit you take from an NPC reflects 75% of its damage',
    });
  }

  const vengeanceCooldown = state.combatTimers.vengeanceCooldownTicks;
  if (vengeanceCooldown > 0) {
    const cooldownText = formatTicksToClock(vengeanceCooldown);
    infoboxes.push({
      id: 'vengeance-cooldown',
      spriteUrl: '/assets/ui/packs/pack-vanilla/spells/lunar_spell/vengeance.png',
      text: cooldownText,
      ticksRemaining: vengeanceCooldown,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Vengeance',
      tooltipDetail: `Can be recast in ${cooldownText}`,
    });
  }

  // RuneLite's Spellbook Reset timer (`GameTimer.SPELLBOOK_SWAP`).
  const { swappedSpellbook } = state;
  if (swappedSpellbook !== undefined) {
    const resetText = formatTicksToClock(swappedSpellbook.ticksRemaining);
    infoboxes.push({
      id: 'spellbook-swap',
      spriteUrl: '/assets/ui/packs/pack-vanilla/spells/lunar_spell/spellbook_swap.png',
      text: resetText,
      ticksRemaining: swappedSpellbook.ticksRemaining,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Spellbook Swap',
      tooltipDetail: `One ${SPELLBOOK_DISPLAY_NAMES[swappedSpellbook.book]} spell (${resetText} remaining)`,
    });
  }

  // One box at a time, as RuneLite's timers plugin shows them (`TimersAndBuffsPlugin`, ANTIVENOM and
  // ANTIPOISON): anti-venom while venom is blocked, counting down to the cutoff, then antipoison.
  if (state.poisonVarp < VENOM_IMMUNITY_CUTOFF) {
    const venomSteps = VENOM_IMMUNITY_CUTOFF - 1 - state.poisonVarp;
    const remainingTicks = venomSteps * POISON_TICK_INTERVAL + state.poisonTickCounter;
    const immunityTimeText = formatTicksToClock(remainingTicks);

    infoboxes.push({
      id: 'antivenom',
      itemId: INFOBOX_ITEM_IDS.antivenom,
      text: immunityTimeText,
      ticksRemaining: remainingTicks,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Anti-venom',
      tooltipDetail: `Venom immunity (${immunityTimeText} remaining)`,
    });
  } else if (state.poisonVarp < 0) {
    const immunityVarpUnits = Math.abs(state.poisonVarp);
    const remainingTicks = (immunityVarpUnits - 1) * POISON_TICK_INTERVAL + state.poisonTickCounter;
    const immunityTimeText = formatTicksToClock(remainingTicks);

    infoboxes.push({
      id: 'antipoison',
      itemId: INFOBOX_ITEM_IDS.antipoison,
      text: immunityTimeText,
      ticksRemaining: remainingTicks,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Antipoison',
      tooltipDetail: `Poison immunity (${immunityTimeText} remaining)`,
    });
  }

  // The engine's own cooldown, read as it stands: it is what stops the next dose, so the box and
  // the refusal can never disagree about when a surge potion can be drunk again.
  const surgeCooldown = state.combatTimers.surgePotionCooldownTicks;

  if (surgeCooldown > 0) {
    const surgeCooldownText = formatTicksToClock(surgeCooldown);
    infoboxes.push({
      id: 'surge-potion-cooldown',
      itemId: INFOBOX_ITEM_IDS.surgePotion,
      text: surgeCooldownText,
      ticksRemaining: surgeCooldown,
      sampledAtTick: state.currentTick,
      tooltipTitle: 'Surge potion',
      tooltipDetail: `Cooldown (${surgeCooldownText} remaining)`,
    });
  }

  const statsToCheck = ['attack', 'strength', 'defence', 'ranged', 'magic'] as const;

  for (const statName of statsToCheck) {
    const stat = state.stats[statName];
    if (stat.current !== stat.max) {
      const config = STAT_CONFIG[statName];
      const diff = stat.current - stat.max;
      const sign = diff > 0 ? '+' : '';

      infoboxes.push({
        id: config.id,
        spriteUrl: config.spriteUrl,
        text: stat.current.toString(),
        tone: diff > 0 ? 'boost' : 'drain',
        tooltipTitle: config.name,
        tooltipDetail: `${config.name}: ${stat.current}/${stat.max} (${sign}${diff})`,
      });
    }
  }

  return infoboxes;
}
