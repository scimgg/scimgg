import { isOlmMainFloorTile, type OlmHeadDirection } from '../../../../encounters/greatOlm/constants';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { FULL, withCtrl } from '../../../__tests__/answersProof';
import { plainEngineFor } from '../../../__tests__/testEngine';
import { TrainingDriver } from '../../../driver';
import type { Sample, TakeInput, Tech, Tile } from '../../../model';
import { retainSample } from '../../../sample';
import { walkTo } from '../../../tech';
import { clawSpecial, headAttacked, headFacing, type OlmWall, wallOf } from '../binding';
import {
  type OlmMethod,
  SPECIAL_TILE_KEYS,
  type StandardLabel,
  specialTile,
  specialTileName,
  standardLabelAt,
  standardTile,
  tileName,
} from '../standardTiles';

/** What the proofs of the Olm methods read off the engine, beside the shared `answersProof.ts`. */

const TILES: readonly Tile[] = Array.from(
  { length: 20 * 40 },
  (_, index): Tile => [20 + (index % 20), 20 + Math.floor(index / 20)],
).filter(([x, y]) => isOlmMainFloorTile(x, y));
/**
 * Every ground click on the floor. Run is on in these lessons, so a click with Ctrl held walks: tried on
 * every tile in full, else along each wall.
 */
export const GROUND_CLICKS: readonly TakeInput[] = TILES.flatMap((tile) => [
  walkTo(tile),
  ...(FULL || tile[0] === 37 || tile[0] === 28 ? [withCtrl(walkTo(tile))] : []),
]);
/** What the head did on `sample`: attacked (his claw's special counts), or not, and where he faces. */
export function headOn(sample: Sample): { readonly attacked: boolean; readonly faces: OlmHeadDirection } {
  return {
    attacked: headAttacked(sample) || clawSpecial(sample) !== null,
    faces: headFacing(sample) as OlmHeadDirection,
  };
}

/** The player stands on the tile labeled `label` on Olm's wall. */
export function standsOn(sample: Sample, label: StandardLabel): boolean {
  const wall = wallOf(sample);
  if (wall === null) return false;
  const [x, y] = sample.state.playerPosition;
  const [tx, ty] = standardTile(wall, label);
  return x === tx && y === ty;
}

/** What a method's lessons call `tile` on the floor: its job in the method; undefined for no tile of theirs. */
export function floorNameAt(method: OlmMethod, wall: OlmWall, tile: Tile): string | undefined {
  const own = SPECIAL_TILE_KEYS.find((key) => `${specialTile(wall, key)}` === `${tile}`);
  if (method === 'melee' && own !== undefined) return specialTileName(own);
  const label = standardLabelAt(wall, tile);
  return (label && tileName(method, label)) ?? undefined;
}

/** What of `world`'s fight a learner sees from its opening, the held frame before their first tick, making no click. */
export function idleFrom(world: Tech, itemStats: ObjTypeLoader | null, ticks: number): Sample[] {
  const driver = new TrainingDriver(plainEngineFor(world, itemStats));
  const samples = [retainSample(driver.applySituation(world).sample)];
  for (let tick = 0; tick < ticks; tick++) samples.push(retainSample(driver.advance()!));
  return samples;
}

/** The ticks of `samples` a hit lands on the player, a miss's 0 included. */
export const hitsOnPlayer = (samples: readonly Sample[]) =>
  samples
    .filter(({ tick, state }) => state.damageHistory.some((hit) => hit.targetId === 'player' && hit.tick === tick))
    .map(({ tick }) => tick);

/** The player stands still on `sample`, with no walk or attack of theirs under way. */
export const standsStill = ({ state, walkTarget, attacking }: Sample) =>
  !attacking &&
  `${state.playerPosition}` === `${state.playerPreviousPosition}` &&
  (walkTarget === null || `${walkTarget}` === `${state.playerPosition}`);
