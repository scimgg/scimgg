import { SimulationEngine } from '../../../core/SimulationEngine';
import type { WorldState } from '../../../core/WorldState';
import { createVerzikNpc } from '../../../npcs/verzik/actors';
import { type Coordinate, PrayerType } from '../../../types/simulation';
import { VERZIK_ACTOR_ID } from '../constants';
import { phaseTwoProjectileImpactTicks } from '../PhaseTwoCombat';
import { VERZIK_START_KEY, VerzikEncounter } from '../VerzikEncounter';

interface TeammateTile {
  readonly id: string;
  readonly tile: Coordinate;
}

/** A recorded urnbomb volley: the selected teammate, the marked tiles and the ticks to landing. */
interface UrnbombCast {
  readonly primary: string;
  readonly actualDelay: number;
  readonly actualMarks: readonly Coordinate[];
}

interface UrnbombFrame {
  readonly tick: number;
  /** The recorder's pre-movement tile, and where they walk to. */
  readonly player: Coordinate;
  readonly after: Coordinate;
  readonly teammates: readonly TeammateTile[];
  readonly overhead?: 'MAGIC' | 'RANGED' | 'MELEE' | null;
  readonly cast?: UrnbombCast;
}

const PROTECTION = {
  MAGIC: PrayerType.ProtectMagic,
  RANGED: PrayerType.ProtectRange,
  MELEE: PrayerType.ProtectMelee,
} as const;

/** Stands the recorded teammates on their tiles as ephemeral NPCs, removing any no longer recorded. */
function placeTeammates(world: WorldState, placed: Set<string>, tiles: readonly TeammateTile[]): void {
  const current = new Set(tiles.map(({ id }) => id));
  for (const id of placed) {
    if (current.has(id)) continue;
    world.removeActor(id);
    placed.delete(id);
  }
  for (const { id, tile } of tiles) {
    const actor = world.getNpc(id);
    if (actor) {
      actor.previousPosition = actor.position;
      actor.position = [...tile];
      continue;
    }
    world.registerNpc({
      ...createVerzikNpc({ id, npcTypeId: -1, position: [...tile], size: 1, hp: 99, tick: world.tick }),
      archetypeId: 'Replay teammate',
      blocksNpcMovement: false,
    });
    placed.add(id);
  }
}

/**
 * Replays recorded urnbomb volleys through the production flight rule
 * (`phaseTwoProjectileImpactTicks`) and hazard resolver (`queueUrnbomb`, `resolveHazards`). The
 * capture supplies each volley, so the boss's own turns are held. `party` marks every player and
 * times the volley on the selected teammate; `recorder` sees only the recorder, the control.
 */
export function replayPartyUrnbombs(start: number, frames: readonly UrnbombFrame[], mode: 'party' | 'recorder') {
  const encounter = new VerzikEncounter();
  const engine = new SimulationEngine({
    encounter,
    enableIntro: false,
    mechanics: { [VERZIK_START_KEY]: 'phase-two-combat', infiniteHealth: true, infinitePrayer: true },
    combatRandom: () => 0.5,
  });
  const phaseTwo = encounter['phaseTwo'];
  const world = engine['worldState'];
  const player = world.getPlayer()!;
  world.getNpc(VERZIK_ACTOR_ID)!.combat.nextActionTick = Number.POSITIVE_INFINITY;
  const teammates = new Set<string>();
  const recordedUrnExposures = new Set<number>();
  const simulatedUrnDamage = new Set<number>();
  const playerTiles = new Map(frames.map(({ tick, player }) => [tick, player.toString()]));
  let urnTimingsMatched = 0;
  let marksMatched = 0;
  let extraMarks = 0;
  let damageIndex = 0;
  for (const frame of frames) {
    const tick = frame.tick - start;
    if (tick !== engine.currentTick + 1) throw new Error(`Missing Phase 2 replay frame before ${frame.tick}`);
    player.position = [...frame.player];
    engine['forceSetProtectionPrayer'](frame.overhead ? PROTECTION[frame.overhead] : null);
    if (mode === 'party') placeTeammates(world, teammates, frame.teammates);
    const { cast } = frame;
    if (cast) {
      const primary = mode === 'party' ? world.getNpc(cast.primary) : player;
      if (!primary) throw new Error(`No replay actor ${cast.primary}`);
      const delay = phaseTwoProjectileImpactTicks(primary.position);
      if (delay === cast.actualDelay) urnTimingsMatched++;
      const recordedMarks = new Set(cast.actualMarks.map((tile) => tile.toString()));
      const landing = frame.tick + cast.actualDelay;
      const recordedPlayerTile = playerTiles.get(landing);
      if (recordedPlayerTile !== undefined && recordedMarks.has(recordedPlayerTile)) recordedUrnExposures.add(landing);
      const marked = mode === 'party' ? [player, ...frame.teammates.map(({ id }) => world.getNpc(id)!)] : [player];
      for (const { position } of marked) {
        if (!phaseTwo.queueUrnbomb(position, tick, delay)) continue;
        if (recordedMarks.has(position.toString())) marksMatched++;
        else extraMarks++;
      }
    }
    engine.advanceTick(frame.after);
    const history = engine.getDamageHistory();
    if (history.slice(damageIndex).some((hit) => hit.source === 'Verzik urnbomb' && hit.effectiveDamage > 0)) {
      simulatedUrnDamage.add(frame.tick);
    }
    damageIndex = history.length;
  }
  return {
    urnTimingsMatched,
    marksMatched,
    extraMarks,
    matchedUrnDamage: [...simulatedUrnDamage].filter((tick) => recordedUrnExposures.has(tick)),
    extraUrnDamage: [...simulatedUrnDamage].filter((tick) => !recordedUrnExposures.has(tick)),
  };
}
