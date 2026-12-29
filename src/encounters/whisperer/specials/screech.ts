import type { NpcActor } from '../../../core/actors/NpcActor';
import { getArenaConfig } from '../../../core/constants';
import { coordToStr } from '../../../core/coordinates';
import type { EncounterContext } from '../../../core/encounters/types';
import { emitEncounterVisual } from '../../../core/events/encounterVisual';
import { actorVisualTarget, npcProjectileSource } from '../../../npcs/projectileCue';
import { createColumn, showColumn } from '../../../npcs/whisperer/adds';
import type { Coordinate } from '../../../types/simulation';
import { emitWhispererAudio } from '../audioCues';
import {
  COLUMN_BLAST_DAMAGE,
  COLUMN_FALL_TICKS,
  COLUMN_LAYOUTS,
  COLUMN_MAX_HITPOINTS,
  COLUMN_TILES,
  SCREECH_BLAST_HEIGHT,
  SCREECH_BLASTS,
  SCREECH_BREATH_TICKS,
  SCREECH_DAMAGE,
  SCREECH_END_TICKS,
  SCREECH_EVERY_TICKS,
  SCREECH_FIRST_TICKS,
  SCREECH_FRAGMENT_CLOSES_TICKS,
  SCREECH_NEAR_TILES,
  SCREECH_REACH_TICKS,
  SCREECH_SHOT_TICKS,
  SCREECH_WAVE_STEPS,
  SPECIAL_ACTIVATION_TICKS,
  SPECIAL_SPOTANIMS,
} from '../constants';
import type { RealmChangeContext, Special, SpecialFight } from './special';

export const SCREECH_SOURCE = 'Screech';

interface Column {
  readonly id: string;
  readonly tile: Coordinate;
  hp: number;
}

/** One of the layouts she deals the columns' hitpoints in, from the west. */
export function columnHitpoints(random: () => number): readonly number[] {
  return COLUMN_LAYOUTS[Math.floor(random() * COLUMN_LAYOUTS.length)];
}

/** The 2×2 right behind a column; she screeches from the south. Inside the column is no cover (Wiki). */
export function isBehindColumn([x, y]: Coordinate, [cx, cy]: Coordinate): boolean {
  return (x === cx || x === cx + 1) && (y === cy + 2 || y === cy + 3);
}

/** How far a tile is from her footprint. */
function tilesFrom({ position: [bx, by], size }: NpcActor, [x, y]: Coordinate): number {
  return Math.max(bx - x, x - (bx + size - 1), by - y, y - (by + size - 1), 0);
}

/** Where a blast's wave runs over the water (recorded): every open tile within reach of her centre, counted in steps. */
function waveTiles([bx, by]: Coordinate): { readonly tile: Coordinate; readonly steps: number }[] {
  const walkable = getArenaConfig().walkableTiles;
  const tiles: { tile: Coordinate; steps: number }[] = [];
  for (let dx = -SCREECH_WAVE_STEPS; dx <= SCREECH_WAVE_STEPS; dx++) {
    const reach = SCREECH_WAVE_STEPS - Math.abs(dx);
    for (let dy = -reach; dy <= reach; dy++) {
      const tile: Coordinate = [bx + 1 + dx, by + 1 + dy];
      if (walkable && !walkable.has(coordToStr(tile))) continue;
      tiles.push({ tile, steps: Math.abs(dx) + Math.abs(dy) });
    }
  }
  return tiles;
}

/** Screech: five blasts, each survived only behind a column, which it breaks while the others lose 20. */
export class Screech implements Special {
  readonly kind = 'screech';
  private columns: Column[] = [];
  /** The blast under way, once it has been read: the special's age then, and the column that covered the player. */
  private shot: { readonly age: number; readonly cover: string | null } | null = null;
  /** Broken on the last hit, standing until `COLUMN_FALL_TICKS` later. */
  private broken: Column[] = [];

  start({ ctx, boss, random, shadowRealm }: SpecialFight): void {
    this.columns = columnHitpoints(random).map((hp, index) => ({
      id: `whisperer-column-${index}`,
      tile: COLUMN_TILES[index],
      hp,
    }));
    for (const { id, tile, hp } of this.columns) {
      ctx.spawnNpc(createColumn(id, tile, hp, COLUMN_MAX_HITPOINTS, shadowRealm, ctx.tick));
    }
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: boss.id, clipId: 'screechHold', delayCycles: 0 }],
      projectiles: [],
      graphics: this.columns.flatMap(({ tile: [x, y] }) =>
        [0, 1, 2, 3].map((corner) => ({
          spotAnimId: SPECIAL_SPOTANIMS.columnRise,
          target: { kind: 'tile' as const, position: [x + (corner & 1), y + (corner >> 1)] as Coordinate },
          delayCycles: 0,
          height: 0,
        })),
      ),
    });
  }

  step(age: number, fight: SpecialFight): boolean {
    if (age === SCREECH_FRAGMENT_CLOSES_TICKS - SPECIAL_ACTIVATION_TICKS.screech) fight.closeFragment();
    const sinceFirst = age - SCREECH_FIRST_TICKS;
    const lastBlast = (SCREECH_BLASTS - 1) * SCREECH_EVERY_TICKS;
    if (sinceFirst < 0) return false;
    const sinceBlast = sinceFirst % SCREECH_EVERY_TICKS;
    if (sinceFirst <= lastBlast + SCREECH_REACH_TICKS) {
      if (sinceBlast === 0) {
        this.shot = null;
        this.blast(fight);
        if (tilesFrom(fight.boss, fight.ctx.playerPos) <= SCREECH_NEAR_TILES) this.shoot(age, fight);
      } else if (sinceBlast === SCREECH_REACH_TICKS && !this.shot) this.shoot(age, fight);
    }
    if (this.shot && age === this.shot.age + SCREECH_SHOT_TICKS) this.land(this.shot.cover, fight);
    if (this.shot && age === this.shot.age + SCREECH_SHOT_TICKS + COLUMN_FALL_TICKS) this.dropBroken(fight.ctx);
    if (sinceBlast === SCREECH_BREATH_TICKS) {
      // Her next breath, and after the last blast the cast that ends it.
      const last = sinceFirst > lastBlast;
      emitEncounterVisual(fight.ctx.tickEvents, {
        animations: [{ actorId: fight.boss.id, clipId: last ? 'bind' : 'screech', delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      });
    }
    return sinceFirst >= lastBlast + SCREECH_END_TICKS;
  }

  charge(age: number) {
    // Empty a tick before the first blast; the later ones show none (recorded).
    return { remaining: SCREECH_FIRST_TICKS - 1 - age, total: SCREECH_FIRST_TICKS - 1 };
  }

  private blast({ ctx, boss }: SpecialFight): void {
    const sheltered = ([x, y]: Coordinate) =>
      this.columns.some(({ tile: [cx, cy] }) => x >= cx && x <= cx + 1 && y >= cy && y <= cy + 3);
    emitWhispererAudio(ctx.tickEvents, 'screechBlast');
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: boss.id, clipId: 'screechBlast', delayCycles: 0 }],
      projectiles: [],
      graphics: [
        {
          spotAnimId: SPECIAL_SPOTANIMS.screech,
          target: actorVisualTarget(boss),
          delayCycles: 0,
          height: SCREECH_BLAST_HEIGHT,
        },
        ...waveTiles(boss.position)
          .filter(({ tile }) => !sheltered(tile))
          .map(({ tile, steps }) => ({
            spotAnimId: SPECIAL_SPOTANIMS.screechWave,
            target: { kind: 'tile' as const, position: tile },
            delayCycles: 5 + 3 * Math.max(0, steps - 2),
            height: 0,
          })),
      ],
    });
  }

  private coverOf(player: Coordinate): Column | undefined {
    return this.columns.find(({ tile }) => isBehindColumn(player, tile));
  }

  /** Read once, on her turn and so before the player's step: the column they stand behind takes it, wherever they go next. Without one they lose the sanity now, and the health as it lands. */
  private shoot(age: number, { ctx, boss, loseSanity }: SpecialFight): void {
    const covering = this.coverOf(ctx.playerPos);
    this.shot = { age, cover: covering?.id ?? null };
    if (!covering) {
      loseSanity(SCREECH_DAMAGE);
      return;
    }
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [
        {
          spotAnimId: SPECIAL_SPOTANIMS.screechColumn,
          sourcePosition: npcProjectileSource(boss),
          target: { kind: 'tile', position: covering.tile },
          startDelayCycles: 0,
          endDelayCycles: 40,
          slope: 127,
          startOffset: 128,
          startHeight: 400,
          endHeight: 40,
        },
      ],
      graphics: [],
    });
  }

  /** The columns lose their hitpoints, the covering one all of them, and a player without cover takes the hit. */
  private land(cover: string | null, { ctx, damages }: SpecialFight): void {
    if (cover === null) damages.push({ source: SCREECH_SOURCE, attackType: 'typeless', baseDamage: SCREECH_DAMAGE });
    for (const column of this.columns) {
      const lost = column.id === cover ? column.hp : Math.min(column.hp, COLUMN_BLAST_DAMAGE);
      column.hp -= lost;
      if (column.hp === 0) this.broken.push(column);
      const actor = ctx.world.getNpc(column.id);
      if (actor) actor.vitals = { ...actor.vitals, hp: column.hp };
      // Seen in both realms (Wiki, "The Whisperer - screech dodging").
      ctx.tickEvents.emit({
        type: 'hitsplat_spawned',
        targetId: column.id,
        amount: lost,
        hitsplatType: 'damage',
        otherSource: true,
      });
    }
    this.columns = this.columns.filter(({ hp }) => hp > 0);
  }

  onRealmChange(shadowRealm: boolean, ctx: RealmChangeContext): void {
    for (const { id } of [...this.columns, ...this.broken]) {
      const actor = ctx.world.getNpc(id);
      if (actor) showColumn(actor, shadowRealm);
    }
  }

  private dropBroken(ctx: Pick<EncounterContext, 'despawnNpc'>): void {
    for (const { id } of this.broken) ctx.despawnNpc(id);
    this.broken = [];
  }

  clear(ctx: Pick<EncounterContext, 'despawnNpc'>): void {
    this.dropBroken(ctx);
    for (const { id } of this.columns) ctx.despawnNpc(id);
    this.columns = [];
  }

  blockers(): readonly Coordinate[] {
    return [...this.columns, ...this.broken].map(({ tile }) => tile);
  }
}
