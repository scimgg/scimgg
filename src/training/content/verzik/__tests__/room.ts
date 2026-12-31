import { expect } from 'vitest';
import { CacheManager } from '../../../../cache/CacheManager';
import { OpenRS2Client } from '../../../../cache/OpenRS2Client';
import { setResolvedArenaConfig } from '../../../../core/constants';
import { isEncounterVisualEvent } from '../../../../core/events/encounterVisual';
import { ENCOUNTER_CORE_MODULES } from '../../../../encounters/modules';
import { refineVerzikArena } from '../../../../encounters/verzik/arena';
import { ArchiveLocTypeLoader } from '../../../../rs/config/loctype/LocTypeLoader';
import { MapLoader } from '../../../../rs/map/MapLoader';
import { openRealCache } from '../../../../test/helpers/real-cache';
import { loadItemStats, plainEngineFor } from '../../../__tests__/testEngine';
import { exampleTake, runAttempt, scriptedPerformer } from '../../../driver';
import { resolveTell, type WaitingInputs } from '../../../guided';
import type { Sample, TakeInput, Tech, Tile } from '../../../model';
import { tilesWithinReach } from '../../../stepMarks';
import { walkTo, worldContextOf } from '../../../tech';

export async function loadRoom() {
  const { cache, info } = await openRealCache([2, 5], 'pinned');
  const manager = new CacheManager(undefined, new OpenRS2Client());
  Reflect.set(manager, 'mapLoader', new MapLoader(cache.getIndex(5)));
  Reflect.set(manager, 'locTypeLoader', new ArchiveLocTypeLoader(info, cache.getIndex(2).getArchive(6)));
  const { descriptor } = ENCOUNTER_CORE_MODULES.find(({ kind }) => kind === 'verzik')!;
  const seed = descriptor.collision?.seed ?? descriptor.playerStart;
  const room = await manager.buildArenaConfig({
    mapX: descriptor.mapSquare.x,
    mapY: descriptor.mapSquare.y,
    seedX: seed[0],
    seedY: seed[1],
  });
  expect(room.collisionMap).not.toBeNull();
  setResolvedArenaConfig('verzik', refineVerzikArena(room));
  return loadItemStats();
}

/** One tick of a played example as the learner sees it, with what they click on it (it lands on the next). */
export interface Frame {
  readonly tick: number;
  readonly sample: Sample;
  readonly clicks: readonly TakeInput[];
}

/** Plays a lesson's example. The first frame is the seek's, which the learner sees standing still. */
export function playExample(world: Tech, stats: Awaited<ReturnType<typeof loadRoom>>) {
  const engine = plainEngineFor(world, stats);
  const play = scriptedPerformer(exampleTake(world), world);
  const frames: Frame[] = [];
  let last: Sample | null = null;
  const { verdict } = runAttempt(
    engine,
    world,
    (context) => {
      const clicks = play(context);
      frames.push({ tick: context.sample.tick, sample: context.sample, clicks });
      return clicks;
    },
    ({ sample }) => {
      last = sample;
    },
  );
  expect(verdict, world.id).toMatchObject({ passed: true });
  frames.push({ tick: last!.tick, sample: last!, clicks: [] });
  return { engine, frames };
}

/** The clicks on the room, in order: a ground tile or Verzik. */
export const roomClicks = (frames: readonly Frame[]) =>
  frames.flatMap(({ tick, sample, clicks }) =>
    clicks.flatMap((input): { tick: number; sample: Sample; on: Tile | 'boss' }[] =>
      input.kind === 'walk'
        ? [{ tick, sample, on: input.to }]
        : input.kind === 'action' && input.action.type === 'attackTarget'
          ? [{ tick, sample, on: 'boss' }]
          : [],
    ),
  );

/** The ticks her attacks start on. */
export const attackTicks = (frames: readonly Frame[], bossId: string) =>
  frames.flatMap(({ tick, sample }) =>
    sample.events.some(
      (event) =>
        isEncounterVisualEvent(event) &&
        event.animations.some(({ actorId, clipId }) => actorId === bossId && clipId !== 'bounce'),
    )
      ? [tick]
      : [],
  );

/** The lesson's count (`TickCount`) on each tick; no entry where none runs. */
export function shownCounts({ count }: Tech, frames: readonly Frame[]): ReadonlyMap<number, number> {
  const shown = new Map<number, number>();
  for (const { tick, sample } of frames) {
    const running = shown.get(tick - 1);
    if (count?.starts(sample)) shown.set(tick, 1);
    else if (count && running !== undefined && running < count.length) shown.set(tick, running + 1);
  }
  return shown;
}

/** A ground click Guided holds for, and where the learner is as it does. */
export interface GroundHold {
  readonly tick: number;
  readonly prompt: string;
  readonly from: Tile;
  readonly marked: Tile;
  /** Why Guided refuses a click on `tile`; null where it takes it. */
  readonly refuses: (tile: Tile) => string | null;
}

/**
 * A learner who does what Guided asks, on the marked tiles but where `own` gives a ground click of theirs, taken or
 * not: what was held for, and the verdict on the whole run.
 */
export function followGuided(
  world: Tech,
  stats: Awaited<ReturnType<typeof loadRoom>>,
  own: (hold: GroundHold) => Tile | undefined = () => undefined,
) {
  const holds: GroundHold[] = [];
  /** What Guided would not hold for, where it says so. */
  const skipped: string[] = [];
  let waiting: WaitingInputs | null = null;
  const engine = plainEngineFor(world, stats);
  const { verdict } = runAttempt(engine, world, ({ sample, position, spawns, nextTick }) => {
    if (position === null) return [];
    const { example } = world.sections.find(({ id }) => id === position.sectionId)!;
    const { tick } = sample;
    const offset = nextTick - position.startTick;
    const tell = resolveTell({
      example,
      where: { sectionId: position.sectionId, cycle: position.cycle, offset, tick },
      sample,
      spawns,
      waiting,
      guidance: world.guidance,
      world: worldContextOf(world),
      tips: world.tips,
    });
    waiting = tell.waiting;
    skipped.push(...tell.skipped.map(({ applicability }) => `tick ${tick}: ${applicability.reason}`));
    const asked = (tell.held?.required ?? []).map(({ input, aim }): TakeInput => {
      if (!aim) return input;
      const [x, y] = sample.state.playerPosition;
      const hold: GroundHold = {
        tick,
        prompt: aim.instruction,
        from: [x, y],
        marked: aim.mark!.step,
        refuses: (to) => {
          const answer = aim.answer({ kind: 'walk', to }, []);
          if ('declined' in answer) return answer.declined;
          if ('unknown' in answer) return answer.unknown;
          return answer.accepted ? null : answer.reason;
        },
      };
      holds.push(hold);
      return walkTo(own(hold) ?? hold.marked);
    });
    const unasked = example.flatMap(({ beforeOffset, input, decision }) =>
      beforeOffset === offset && decision === undefined && input.kind !== 'spawned' ? [input] : [],
    );
    return [...asked, ...unasked];
  });
  return { engine, holds, skipped, verdict };
}

/** The clicks Guided takes on `hold`, near the learner and around the marked tile. */
export const clicksTaken = ({ from, marked, refuses }: GroundHold): Tile[] =>
  [marked, ...tilesWithinReach(from), ...tilesWithinReach(marked)].filter((tile) => refuses(tile) === null);
