import { coordToStr } from '../../../core/coordinates';
import { emitEncounterVisual } from '../../../core/events/encounterVisual';
import { actorVisualTarget } from '../../../npcs/projectileCue';
import type { Coordinate } from '../../../types/simulation';
import { emitWhispererAudio } from '../audioCues';
import {
  DARK_SEED_DAMAGE,
  LEECH_DAMAGE,
  SEEDS_CLEAN_SANITY,
  SEEDS_FAIL_END_TICKS,
  SEEDS_FAIL_HIT_TICKS,
  SEEDS_FAIL_MAX_DAMAGE,
  SEEDS_SHORT,
  SEEDS_TICKS,
  SPECIAL_SPOTANIMS,
  WHISPERER_TILE,
} from '../constants';
import type { SeedVisual } from '../snapshot';
import type { Special, SpecialFight } from './special';

/**
 * The four seed patterns, north up, her centre tile in the middle: `o` a light seed, `x` a dark one. The Wiki's
 * four route diagrams as OpenScim's data lists them. The Awakened recording showed `DIAGONALS_MORE` and `TRIANGLES`,
 * tile for tile, and a screenshot of an Awakened fight `DIAGONALS`; RuneLite's Awakened tile pack, made apart from it, marks the same tiles for all four.
 */
const DIAGONALS = `
  . . o . x . o . .
  . . . . . x . x .
  o . . . o . x . o
  . . . . . . . x .
  x . o . . . o . x
  . x . . . . . . .
  o . x . o . . . o
  . x . x . . . . .
  . . o . x . o . .`;
const DIAGONALS_MORE = `
  . . o . o . o . .
  . . . . . x . x .
  o . . . o . x . o
  . . . . . . . x .
  o . o . . . o . o
  . x . . . . . . .
  o . x . o . . . o
  . x . x . . . . .
  . . o . o . o . .`;
const FENCES = `
  . . . . . x x x . . . . .
  . . . . . . . . . . . . .
  . . . . . o x o . . . . .
  . . . . . . . . . . . . .
  . o . o . . . . . o . o .
  . . . . . . . . . . . . .
  x o x x . . . . . x x o x
  . . . . . . . . . . . . .
  . o . o . . . . . o . o .
  . . . . . . . . . . . . .
  . . . . . o x o . . . . .
  . . . . . . . . . . . . .
  . . . . . x x x . . . . .`;
const TRIANGLES = `
  . . . . . o x o . . . . .
  . . . . . . . . . . . . .
  . . . . . o x o . . . . .
  . . . . . . . . . . . . .
  . x . o . . . . . o . x .
  . . . . . . . . . . . . .
  x o x x . . . . . x x o x
  . . . . . . . . . . . . .
  . x . o . . . . . o . x .
  . . . . . . . . . . . . .
  . . . . . o x o . . . . .
  . . . . . . . . . . . . .
  . . . . . o x o . . . . .`;

function parsePattern(drawing: string): SeedVisual[] {
  const rows = drawing
    .trim()
    .split('\n')
    .map((row) => row.trim().split(' '));
  const half = (rows.length - 1) / 2;
  return rows.flatMap((row, down) =>
    row.flatMap((mark, across) =>
      mark === '.'
        ? []
        : [
            {
              tile: [WHISPERER_TILE[0] + 1 + across - half, WHISPERER_TILE[1] + 1 + half - down] as Coordinate,
              light: mark === 'o',
            },
          ],
    ),
  );
}

export const SEED_PATTERNS: readonly (readonly SeedVisual[])[] = [DIAGONALS, DIAGONALS_MORE, FENCES, TRIANGLES].map(
  parsePattern,
);

export const LEECHES_SOURCE = 'Shadow leeches';

const tileGraphic = (spotAnimId: number, position: Coordinate) => ({
  spotAnimId,
  target: { kind: 'tile' as const, position },
  delayCycles: 0,
  height: 0,
});

/** Corrupted Seeds: step on every light seed in time. A dark one hurts and costs the sanity reward. */
export class CorruptedSeeds implements Special {
  readonly kind = 'seeds';
  private standing: SeedVisual[] = [];
  private clean = true;
  /** The time the pattern gives. */
  private ticks: number = SEEDS_TICKS;
  /** Set once the time has run out on a light seed. */
  endTicks?: Special['endTicks'];

  start({ ctx, random }: SpecialFight): void {
    this.standing = [...SEED_PATTERNS[Math.floor(random() * SEED_PATTERNS.length)]];
    if (this.lightLeft() === SEEDS_SHORT.light) this.ticks = SEEDS_SHORT.ticks;
    emitEncounterVisual(ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: this.standing.map(({ tile }) => tileGraphic(SPECIAL_SPOTANIMS.seedSpawn, tile)),
    });
  }

  step(age: number, fight: SpecialFight): boolean {
    const breath = age === 2 ? 'screech' : age === 4 ? 'screechHold' : null;
    if (breath) {
      emitEncounterVisual(fight.ctx.tickEvents, {
        animations: [{ actorId: fight.boss.id, clipId: breath, delayCycles: 0 }],
        projectiles: [],
        graphics: [],
      });
    }
    // On the last tick the time runs out first: a seed stepped on just then hatches all the same (recorded in Awakened).
    if (age < this.ticks) return this.squash(fight);
    fight.hitLater(SEEDS_FAIL_HIT_TICKS, {
      source: LEECHES_SOURCE,
      attackType: 'typeless',
      baseDamage: Math.min(SEEDS_FAIL_MAX_DAMAGE, LEECH_DAMAGE * this.lightLeft()),
    });
    fight.say('seedsFailed');
    this.endTicks = SEEDS_FAIL_END_TICKS;
    this.end(fight);
    return true;
  }

  charge(age: number) {
    return { remaining: this.ticks - age, total: this.ticks };
  }

  private lightLeft(): number {
    return this.standing.filter(({ light }) => light).length;
  }

  /**
   * The seed the player stands on, true for the last light one. It is read on her turn, so a seed goes the tick after the step onto it (recorded on every one), and one run over is left standing (OpenScim, from play).
   */
  private squash(fight: SpecialFight): boolean {
    const under = coordToStr(fight.ctx.playerPos);
    const seed = this.standing.find(({ tile }) => coordToStr(tile) === under);
    if (!seed) return false;
    // The last light seed is not squashed: it hatches as the special ends, and its leech brings the sanity (recorded).
    if (seed.light && this.lightLeft() === 1) {
      if (this.clean) fight.gainSanity(SEEDS_CLEAN_SANITY);
      fight.say(this.clean ? 'seedsPerfect' : 'seedsDone');
      this.end(fight);
      return true;
    }
    this.standing = this.standing.filter((other) => other !== seed);
    emitWhispererAudio(fight.ctx.tickEvents, 'seedStomp');
    if (!seed.light) {
      this.clean = false;
      fight.damages.push({ source: 'Corrupted seed', attackType: 'typeless', baseDamage: [...DARK_SEED_DAMAGE] });
    }
    const { seedStomp, seedStompShadow, seedVanish, seedVanishShadow } = SPECIAL_SPOTANIMS;
    // A dark one bursts with the graphic that the other realm's vanish with at the end (recorded).
    const [outside, inside] = seed.light ? [seedStomp, seedStompShadow] : [seedVanish, seedVanishShadow];
    emitEncounterVisual(fight.ctx.tickEvents, {
      animations: [],
      projectiles: [],
      graphics: [tileGraphic(fight.shadowRealm ? inside : outside, seed.tile)],
    });
    return false;
  }

  /** Dark seeds vanish; light ones left hatch, a leech flying from each to the player. */
  private end({ ctx, boss, shadowRealm }: SpecialFight): void {
    const player = ctx.world.getPlayer();
    const { seedHatch, seedHatchShadow, seedVanish, seedVanishShadow } = SPECIAL_SPOTANIMS;
    const [hatch, vanish] = shadowRealm ? [seedHatch, seedVanish] : [seedHatchShadow, seedVanishShadow];
    emitWhispererAudio(ctx.tickEvents, shadowRealm ? 'seedsEndShadow' : 'seedsEnd');
    emitEncounterVisual(ctx.tickEvents, {
      animations: [{ actorId: boss.id, clipId: 'screechBlast', delayCycles: 0 }],
      graphics: this.standing.map(({ tile, light }) => tileGraphic(light ? hatch : vanish, tile)),
      projectiles: player
        ? this.standing
            .filter(({ light }) => light)
            .map(({ tile: [x, y] }) => ({
              spotAnimId: SPECIAL_SPOTANIMS.leech,
              sourcePosition: [x + 0.5, y + 0.5] as Coordinate,
              target: actorVisualTarget(player),
              startDelayCycles: 30,
              endDelayCycles: 70,
              slope: 255,
              startOffset: 0,
              startHeight: 0,
              endHeight: 0,
            }))
        : [],
    });
    this.standing = [];
  }

  clear(): void {
    this.standing = [];
  }

  seeds(): readonly SeedVisual[] {
    return this.standing;
  }
}
