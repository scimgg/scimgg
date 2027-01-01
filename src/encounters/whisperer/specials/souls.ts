import type { NpcActor } from '../../../core/actors/NpcActor';
import { applyNpcHealing } from '../../../core/combat/npcHealing';
import { damageableHitpoints, isHealthHeld } from '../../../core/combat/npcHealthHold';
import type { EncounterContext } from '../../../core/encounters/types';
import { emitEncounterVisual } from '../../../core/events/encounterVisual';
import type { TickEvents } from '../../../core/events/TickEvents';
import { actorVisualTarget, npcProjectileSource } from '../../../npcs/projectileCue';
import { createSoul, SOUL_NPC_ID, SOUL_SHADOW_NPC_ID } from '../../../npcs/whisperer/adds';
import type { Coordinate } from '../../../types/simulation';
import { emitWhispererAudio } from '../audioCues';
import {
  SOUL_CHANT_TICKS,
  SOUL_TILES,
  SOULS_ALL_DAMAGE,
  SOULS_ALL_HIT_TICKS,
  SOULS_FAIL_DAMAGE,
  SOULS_FAIL_HEAL,
  SOULS_FAIL_PRAYER,
  SOULS_FAIL_SANITY,
  SOULS_PAYOUT_TICKS,
  SOULS_RESOLVE_TICKS,
  SOULS_REWARD_DAMAGE,
  SOULS_REWARD_PERCENT,
  SOULS_REWARD_SANITY,
  SOULS_TICKS,
  SPECIAL_ACTIVATION_TICKS,
  SPECIAL_SPOTANIMS,
} from '../constants';
import type { RealmChangeContext, Special, SpecialFight } from './special';

export type SoulSet = 'vita' | 'oratio' | 'sanitas' | 'mors';
/** The four sets, four souls each in Awakened (recorded, three times). `SOUL_SET_COLORS` colors them in the Shadow Realm. */
export const SOUL_SETS: Readonly<Record<SoulSet, { readonly phrase: string; readonly size: number }>> = {
  vita: { phrase: 'Vita!', size: 4 },
  oratio: { phrase: 'Oratio!', size: 4 },
  sanitas: { phrase: 'Sanitas!', size: 4 },
  mors: { phrase: 'Mors!', size: 4 },
};

/** The Mors souls' hit. */
export const SOULS_SOURCE = 'Soul Siphon';
/** The Sanitas souls' own hit, which takes as much sanity. */
export const SOULS_SANITY_SOURCE = 'Soul Siphon (Sanitas)';
const STRANGE_WHISPER_ORDER: readonly SoulSet[] = ['sanitas', 'mors', 'vita', 'oratio'];

/** The chant's end, however early the last soul died (recorded), counted from the special's message, a tick after her teleport. */
const CHANT_END_AGE = SOULS_TICKS - SPECIAL_ACTIVATION_TICKS.souls + 1;

interface Soul {
  readonly id: string;
  readonly tile: Coordinate;
  readonly set: SoulSet;
}

/** Damage from the souls to her, never her last hitpoint: the marks stand far above it. */
export function hurtBySouls(boss: NpcActor, amount: number, events: TickEvents, otherSource?: true): void {
  const dealt = Math.min(amount, damageableHitpoints(boss) - 1);
  if (dealt <= 0) return;
  if (!isHealthHeld(boss)) boss.vitals = { ...boss.vitals, hp: boss.vitals.hp - dealt };
  events.emit({
    type: 'hitsplat_spawned',
    targetId: boss.id,
    amount: dealt,
    hitsplatType: 'damage',
    ...(otherSource ? { otherSource } : {}),
  });
}

/** The sets dealt at random over the sixteen tiles: no two of the three deals recorded were alike. */
export function dealSouls(random: () => number): SoulSet[] {
  const sets = (Object.keys(SOUL_SETS) as SoulSet[]).flatMap((set) => Array<SoulSet>(SOUL_SETS[set].size).fill(set));
  for (let index = sets.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [sets[index], sets[other]] = [sets[other], sets[index]];
  }
  return sets;
}

/** Soul Siphon: kill every soul from within the Shadow Realm before the chant ends; each whole set has its effect. */
export class SoulSiphon implements Special {
  readonly kind = 'souls';
  private souls: Soul[] = [];
  private spawned = false;
  /** The whole sets killed, in order. */
  private readonly broken: SoulSet[] = [];
  /** Killed while the player was already outside the Shadow Realm: gone on the next tick, without a death clip (recorded, three times). */
  private unseen: string[] = [];
  /** The phrases since the player last crossed over. */
  private phrases = 0;
  /** A phrase is due as the tick ends (`endTick`). */
  private phraseDue = false;
  /** The chant's end, in ticks after the pulse. */
  private endedAge: number | null = null;

  start({ ctx, boss, random }: SpecialFight): void {
    this.souls = dealSouls(random).map((set, index) => ({
      id: `whisperer-soul-${ctx.tick}-${index}`,
      tile: SOUL_TILES[index],
      set,
    }));
    emitWhispererAudio(ctx.tickEvents, 'soulsCast');
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      graphics: [],
      projectiles: this.souls.map(({ tile }) => ({
        spotAnimId: SPECIAL_SPOTANIMS.soulSpawn,
        sourcePosition: npcProjectileSource(boss),
        target: { kind: 'tile', position: tile },
        startDelayCycles: 0,
        endDelayCycles: 60,
        slope: 127,
        startOffset: 128,
        startHeight: 500,
        endHeight: 0,
      })),
    });
  }

  step(age: number, fight: SpecialFight): boolean {
    const { ctx, boss, shadowRealm } = fight;
    this.dropUnseen(ctx);
    if (age === 1) {
      const center: Coordinate = [boss.position[0] + 1, boss.position[1] + 1];
      emitWhispererAudio(ctx.tickEvents, 'soulsLand');
      this.spawned = true;
      for (const { id, tile, set } of this.souls) {
        ctx.spawnNpc(createSoul(id, tile, center, set, shadowRealm, ctx.tick));
      }
    }
    // None on the tick the chant ends (recorded).
    const chanting = this.endedAge === null && shadowRealm && age >= 2 && age < CHANT_END_AGE;
    this.phraseDue = chanting && age % SOUL_CHANT_TICKS === 1;
    if (this.endedAge === null) {
      if (age >= CHANT_END_AGE) this.endChant(age, fight);
      return false;
    }
    if (age === this.endedAge + SOULS_RESOLVE_TICKS) {
      emitEncounterVisual(ctx.tickEvents, {
        animations: [{ actorId: boss.id, clipId: 'soulResolve', delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      });
    }
    if (age < this.endedAge + SOULS_PAYOUT_TICKS) return false;
    this.payOut(fight);
    return true;
  }

  /** After the tick's hits: a soul killed on a phrase's tick does not speak it (recorded in Awakened, 15 of 15). */
  endTick({ tickEvents, world }: Pick<EncounterContext, 'tickEvents' | 'world'>): void {
    const speaking = this.phraseDue ? this.souls.filter(({ id }) => world.getNpc(id)?.alive) : [];
    this.phraseDue = false;
    if (speaking.length === 0) return;
    // They raise their arms on the first phrase after the player crosses over, then on every other one (recorded).
    if (this.phrases++ % 2 === 0) {
      emitEncounterVisual(tickEvents, {
        animations: speaking.map(({ id }) => ({ actorId: id, clipId: 'chant', delayCycles: 0 })),
        projectiles: [],
        graphics: [],
      });
    }
    for (const { id, set } of speaking) {
      tickEvents.emit({
        type: 'overhead_text',
        anchor: { kind: 'actor', actorId: id },
        overheadText: SOUL_SETS[set].phrase,
        overheadCycle: SOUL_CHANT_TICKS,
      });
    }
  }

  charge(age: number) {
    // Full as the souls appear, a tick after the pulse (recorded).
    return age >= 1 && this.endedAge === null ? { remaining: CHANT_END_AGE - age, total: CHANT_END_AGE - 1 } : null;
  }

  /** The chant ends: each soul left flies back into her. What they give and take follows `SOULS_PAYOUT_TICKS` later. */
  private endChant(age: number, fight: SpecialFight): void {
    const { ctx, boss, shadowRealm } = fight;
    this.endedAge = age;
    fight.closeFragment();
    for (const { id } of this.souls) {
      const actor = ctx.world.getNpc(id);
      if (actor) actor.untargetable = true;
    }
    if (this.souls.length > 0) emitWhispererAudio(ctx.tickEvents, 'soulsReturn');
    emitWhispererAudio(ctx.tickEvents, 'soulsEnd');
    emitEncounterVisual(ctx.tickEvents, {
      animations: [...this.souls.map(({ id }) => ({ actorId: id, clipId: 'fade', delayCycles: 0 }))],
      graphics: [],
      projectiles: this.souls.map(({ tile: [x, y] }) => ({
        spotAnimId: shadowRealm ? SPECIAL_SPOTANIMS.soulAbsorbShadow : SPECIAL_SPOTANIMS.soulAbsorb,
        sourcePosition: [x + 0.5, y + 0.5],
        target: actorVisualTarget(boss),
        startDelayCycles: 0,
        endDelayCycles: 60,
        slope: 127,
        startOffset: 128,
        startHeight: 0,
        endHeight: 400,
      })),
    });
  }

  /** Awakened: every set killed takes effect, and every set left works for her the same way (Wiki; the amounts fit four recorded chants). The graphic is always on the player, and on her only as she heals or after a full clear (recorded, with the player outside). */
  private payOut(fight: SpecialFight): void {
    const { ctx, boss } = fight;
    const player = ctx.world.getPlayer();
    emitWhispererAudio(ctx.tickEvents, 'soulsReward', [boss.position[0] + 1, boss.position[1] + 1]);
    const cleared = this.souls.length === 0;
    for (const set of this.broken) {
      // A full clear's one hit, a tick later, takes the place of Mors' (recorded, twice).
      if (set !== 'mors' || !cleared) this.reward(set, fight);
    }
    // The sets left, in the order the Strange Whisper names them (recorded).
    const left = STRANGE_WHISPER_ORDER.filter((set) => this.souls.some((soul) => soul.set === set));
    const struck = [...(player ? [player] : []), ...(cleared || left.includes('vita') ? [boss] : [])];
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: struck.map((actor) => ({
        spotAnimId: fight.shadowRealm ? SPECIAL_SPOTANIMS.soulRewardShadow : SPECIAL_SPOTANIMS.soulReward,
        target: actorVisualTarget(actor),
        delayCycles: 0,
        height: 0,
      })),
    });
    if (cleared) {
      fight.hurtBossLater(SOULS_ALL_HIT_TICKS, SOULS_ALL_DAMAGE);
      fight.say('soulsFull');
      return;
    }
    if (left.includes('sanitas')) {
      fight.damages.push({ source: SOULS_SANITY_SOURCE, attackType: 'typeless', baseDamage: SOULS_FAIL_SANITY });
    }
    if (left.includes('oratio')) ctx.drainPlayerPrayer(SOULS_FAIL_PRAYER);
    if (left.includes('mors')) {
      fight.damages.push({ source: SOULS_SOURCE, attackType: 'typeless', baseDamage: [...SOULS_FAIL_DAMAGE] });
    }
    if (left.includes('vita')) applyNpcHealing(boss, SOULS_FAIL_HEAL, ctx.tickEvents);
    fight.say(this.broken.length > 0 ? 'soulsPartial' : 'soulsFailed');
    ctx.tickEvents.emit({
      type: 'game_message',
      kind: 'public',
      speaker: 'Strange Whisper',
      segments: [{ text: `${left.map((set) => SOUL_SETS[set].phrase.replace('!', '')).join(' ')}.` }],
    });
  }

  onNpcDefeated(npcId: string, { ctx, shadowRealm }: SpecialFight): void {
    const soul = this.souls.find(({ id }) => id === npcId);
    if (soul && !shadowRealm) this.unseen.push(npcId);
    if (!soul || this.endedAge !== null) return;
    emitWhispererAudio(ctx.tickEvents, 'soulDeath');
    this.souls = this.souls.filter((other) => other !== soul);
    if (!this.souls.some(({ set }) => set === soul.set)) this.broken.push(soul.set);
  }

  private reward(set: SoulSet, fight: SpecialFight): void {
    const player = fight.ctx.world.getPlayer();
    if (!player) return;
    if (set === 'vita') {
      const { hp, maxHp } = player.vitals;
      const healed = Math.max(hp, Math.min(maxHp, hp + Math.floor((maxHp * SOULS_REWARD_PERCENT) / 100)));
      player.vitals = { ...player.vitals, hp: healed };
      player.stats = { ...player.stats, hitpoints: { ...player.stats.hitpoints, current: healed } };
    } else if (set === 'oratio') {
      const { points, maxPoints } = player.prayerState;
      const restored = Math.min(maxPoints, points + Math.floor((maxPoints * SOULS_REWARD_PERCENT) / 100));
      player.prayerState = { ...player.prayerState, points: restored };
    } else if (set === 'sanitas') fight.gainSanity(SOULS_REWARD_SANITY);
    else hurtBySouls(fight.boss, SOULS_REWARD_DAMAGE, fight.ctx.tickEvents);
  }

  onRealmChange(shadowRealm: boolean, ctx: RealmChangeContext): void {
    this.phrases = 0;
    for (const { id } of this.souls) {
      const actor = ctx.world.getNpc(id);
      if (!actor) continue;
      actor.npcTypeId = shadowRealm ? SOUL_SHADOW_NPC_ID : SOUL_NPC_ID;
      if (shadowRealm && this.endedAge === null) delete actor.untargetable;
      else actor.untargetable = true;
    }
  }

  private dropUnseen(ctx: Pick<EncounterContext, 'despawnNpc'>): void {
    for (const id of this.unseen) ctx.despawnNpc(id);
    this.unseen = [];
  }

  clear(ctx: Pick<EncounterContext, 'despawnNpc'>): void {
    this.dropUnseen(ctx);
    if (this.spawned) for (const { id } of this.souls) ctx.despawnNpc(id);
    this.souls = [];
  }
}
