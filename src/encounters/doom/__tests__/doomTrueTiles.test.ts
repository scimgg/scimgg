import { describe, expect, it } from 'vitest';
import { DOOM_EARTHEN_SHIELD_NPC_ID } from '../../../npcs/doom/actors';
import { npcTrueTileBounds, sceneNpcHighlights } from '../../../types/npcHighlight';
import { BOOLEAN_MECHANICS_KEY_SET, type Coordinate } from '../../../types/simulation';
import { DOOM_KIND } from '../../catalog';
import { encounterPresentationModuleForKind } from '../../presentationModules';
import { buildDoomControls, DOOM_SHIELD_TRUE_TILE_KEY } from '../controls';
import { attack, startDoomRun, walk } from '../trace';
import { doomNpcHighlights, SHIELD_TRUE_TILE_COLOR } from '../trueTiles';
import { QUIET, restoreArenaAfterEach, toSurface } from './doomTestKit';

restoreArenaAfterEach();

const apart = (a: Coordinate, b: Coordinate) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

describe('Earthen shield tiles: the option', () => {
  const controls = buildDoomControls();
  const toggle = controls.mechanicsToggles.find((entry) => entry.key === DOOM_SHIELD_TRUE_TILE_KEY);

  it('is a practice aid checkbox labelled "Earthen shield tiles", on by default', () => {
    expect(toggle).toBeDefined();
    expect(toggle?.label).toBe('Earthen shield tiles');
    expect(toggle?.group).toBe('aid');
    expect(toggle?.choices).toBeUndefined();
    expect(toggle?.setup).toBeUndefined();
    expect(controls.defaultMechanicsConfig[DOOM_SHIELD_TRUE_TILE_KEY]).toBe(true);
  });

  it('persists as a boolean setting', () => {
    expect(BOOLEAN_MECHANICS_KEY_SET.has(DOOM_SHIELD_TRUE_TILE_KEY)).toBe(true);
  });
});

describe('Earthen shield tiles: the declared highlight', () => {
  it('outlines the earthen shield and nothing else while on, and reads an unset option as on', () => {
    for (const mechanics of [{ [DOOM_SHIELD_TRUE_TILE_KEY]: true }, {}]) {
      expect(doomNpcHighlights(mechanics)).toEqual([
        {
          npcTypeId: DOOM_EARTHEN_SHIELD_NPC_ID,
          npcName: 'Earthen shield',
          mode: 'trueTile',
          color: SHIELD_TRUE_TILE_COLOR,
        },
      ]);
    }
  });

  it('declares nothing while off', () => {
    expect(doomNpcHighlights({ [DOOM_SHIELD_TRUE_TILE_KEY]: false })).toEqual([]);
  });

  it("is the Doom presentation module's declaration", () => {
    expect(encounterPresentationModuleForKind(DOOM_KIND)?.npcHighlights).toBe(doomNpcHighlights);
  });

  it("leaves the player's own entries alone, on or off", () => {
    const user = [
      { npcName: 'Doom', npcTypeId: 14707, mode: 'trueTile' as const, color: '#6fb0ae' },
      { npcName: 'Shield', npcTypeId: DOOM_EARTHEN_SHIELD_NPC_ID, mode: 'trueTile' as const, color: '#ff0000' },
    ];
    const on = sceneNpcHighlights(user, true, doomNpcHighlights({}));
    expect(on.slice(0, 2)).toEqual(user);
    expect(on.filter((entry) => entry.npcTypeId === DOOM_EARTHEN_SHIELD_NPC_ID)).toEqual([user[1]]);
    expect(sceneNpcHighlights(user, true, doomNpcHighlights({ [DOOM_SHIELD_TRUE_TILE_KEY]: false }))).toEqual(user);
  });
});

describe('Earthen shield tiles: the outline is the cover', () => {
  it('covers the 3 by 3 the shield stands on each tick it walks, the tiles a shockwave spares', () => {
    const run = startDoomRun({ seed: 12, mechanics: QUIET });
    toSurface(run);
    run.stepUntil((row) => row.earth > 0, 20);
    const nodes = run.world.getNpcs().filter((npc) => npc.id.startsWith('doom-earth-'));
    const second = [...nodes].sort(
      (a, b) => apart(a.position, run.player.position) - apart(b.position, run.player.position),
    )[0]!;
    const first = nodes.find((node) => apart(node.position, second.position) >= 6)!;
    run.step([attack({ id: first.id })]);
    run.stepUntil(() => !run.world.getNpc(first.id)?.alive, 12);
    run.step([attack({ id: second.id })]);
    let row = run.stepUntil((entry) => entry.earthenShield !== null, 12).pop()!;
    let ticks = 0;
    let moved = false;
    let spared = false;
    for (let guard = 0; guard < 40 && row.earthenShield !== null; guard++) {
      const shield = run.engine.getState().npcs.find((npc) => npc.npcTypeId === DOOM_EARTHEN_SHIELD_NPC_ID);
      expect(shield).toBeDefined();
      // The outline the renderer draws for the declared highlight: the shield's own footprint on its true tile.
      expect(npcTrueTileBounds(shield!)).toEqual({
        minX: row.earthenShield[0],
        minY: row.earthenShield[1],
        maxX: row.earthenShield[0] + 2,
        maxY: row.earthenShield[1] + 2,
      });
      ticks += 1;
      const before = row.earthenShield;
      // Stand on the outline's middle tile: there the shockwave does nothing.
      row = run.step([walk(before[0] + 1, before[1] + 1)]);
      if (row.earthenShield && apart(row.earthenShield, before) > 0) moved = true;
      if (row.attacks.some((entry) => entry.name === 'shockwave')) {
        expect(row.damage.filter((entry) => entry.source === 'DoomShockwave')).toEqual([]);
        spared = true;
      }
    }
    expect(ticks).toBeGreaterThan(3);
    expect(moved).toBe(true);
    expect(spared).toBe(true);
  });
});
