import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrayerType } from '../../../types/simulation';
import { getArenaAllowUnboundedFallback, getArenaConfig, setArenaConfig } from '../../constants';
import type { PlayerInput } from '../../playerInput';
import { hadEffect, isLegalInput } from '../inputs';
import type { PartnerSelf } from '../view';
import { BOSS, carrying, SHARK, selfWith, viewWith } from './partnerFixtures';

const arena = getArenaConfig();
const unbounded = getArenaAllowUnboundedFallback();
beforeEach(() => {
  const walkableTiles = new Set(['10,10', '11,10']);
  const bounds = { minX: 0, maxX: 63, minY: 0, maxY: 63, width: 64, height: 64 };
  setArenaConfig({ bounds, walkableTiles, collisionMap: null });
});
afterEach(() => setArenaConfig(arena, unbounded));

const attack: PlayerInput = { kind: 'action', action: { type: 'attackTarget', targetId: 'boss' } };
const eat: PlayerInput = { kind: 'action', action: { type: 'itemAction', inventoryIndex: 0 } };
const walk = (x: number, y: number): PlayerInput => ({ kind: 'walk', to: [x, y] });
const pray: PlayerInput = { kind: 'action', action: { type: 'protectionPrayer', prayer: PrayerType.ProtectMagic } };
const mark: PlayerInput = { kind: 'action', action: { type: 'castMarkOfDarkness' } };

describe('what a partner may click', () => {
  it('is a control the engine takes from a partner, on something it has seen', () => {
    for (const action of [
      { type: 'castThrall', spellName: 'Resurrect Greater Ghost' },
      { type: 'pickupGroundItem', groundItemId: 'g' },
      { type: 'setBossHp', hp: 1 },
      { type: 'encounterCommand', command: { encounter: 'x', type: 'y' } },
    ]) {
      expect(isLegalInput({ kind: 'action', action } as unknown as PlayerInput, viewWith())).toBe(false);
    }
  });

  it('is on the screen', () => {
    expect(isLegalInput(attack, viewWith())).toBe(true);
    expect(isLegalInput(attack, viewWith({}, [{ ...BOSS, clickable: false }]))).toBe(false);
    expect(isLegalInput(attack, viewWith({}, []))).toBe(false);
    expect(isLegalInput(walk(11, 10), viewWith())).toBe(true);
    expect(isLegalInput(walk(12, 10), viewWith())).toBe(false);
    expect(isLegalInput(eat, viewWith())).toBe(false);
    expect(isLegalInput(eat, viewWith({ inventory: carrying(SHARK) }))).toBe(true);
    // Ctrl goes with a click in the world; the engine's own input route throws on this one.
    expect(isLegalInput({ ...eat, ctrl: true }, viewWith({ inventory: carrying(SHARK) }))).toBe(false);
    const use: PlayerInput = { kind: 'action', action: { type: 'locInteraction', key: 'gate' } };
    expect(isLegalInput(use, viewWith())).toBe(false);
    expect(isLegalInput(use, { ...viewWith(), objects: ['gate'] })).toBe(true);
    const allOff: PlayerInput = { kind: 'action', action: { type: 'protectionPrayer', prayer: null } };
    expect(isLegalInput(allOff, viewWith())).toBe(false);
  });
});

describe('whether a click did anything', () => {
  const did = (inputs: PlayerInput[], before: Partial<PartnerSelf>, after: Partial<PartnerSelf>, npcs = [BOSS]) =>
    inputs.map((_, index) => hadEffect(inputs, index, selfWith(before), viewWith(after, npcs)));
  const fighting = { attackTarget: 'boss', attacking: true };

  it('an attack click: not on the target already attacked, unless something called the attack off', () => {
    expect(did([attack], {}, fighting)).toEqual([true]);
    expect(did([attack], fighting, fighting)).toEqual([false]);
    expect(did([eat, attack], { ...fighting, inventory: carrying(SHARK) }, fighting)).toEqual([true, true]);
    // Refused: the boss still stands there, and is not the target.
    expect(did([attack], {}, {})).toEqual([false]);
    // It died on that tick.
    expect(did([attack], {}, {}, [])).toEqual([true]);
  });

  it('a ground click: not a repeat, a click dropped by a hold, or one replaced in the same tick', () => {
    const walking = { walkTarget: [11, 10] as const };
    expect(did([walk(11, 10)], {}, walking)).toEqual([true]);
    expect(did([walk(11, 10)], walking, walking)).toEqual([false]);
    expect(did([walk(11, 10)], {}, {})).toEqual([false]);
    expect(did([walk(11, 10), attack], {}, fighting)).toEqual([false, true]);
    // On its own tile it ends the attack.
    expect(did([walk(10, 10)], fighting, { walkTarget: [10, 10] })).toEqual([true]);
    expect(did([walk(10, 10)], {}, { walkTarget: [10, 10] })).toEqual([false]);
  });

  it('a prayer, a bite or a spell: only if the character shows it', () => {
    expect(did([pray], {}, { protection: PrayerType.ProtectMagic })).toEqual([true]);
    expect(did([pray, pray], {}, {})).toEqual([false, false]);
    expect(did([eat], { inventory: carrying(SHARK) }, { inventory: carrying(SHARK) })).toEqual([false]);
    const cast = { ...selfWith().timers, markOfDarknessCooldownTicks: 9 };
    expect(did([mark], {}, { timers: cast })).toEqual([true]);
    expect(did([mark], { timers: cast }, { timers: { ...cast, markOfDarknessCooldownTicks: 8 } })).toEqual([false]);
  });
});

it('keeps the partner framework off encounters and training', () => {
  const directory = resolve(import.meta.dirname, '..');
  const files = readdirSync(directory).filter((name) => name.endsWith('.ts'));
  expect(files).toContain('controller.ts');
  for (const file of files) {
    const imports = [...readFileSync(join(directory, file), 'utf8').matchAll(/from '([^']+)'/g)].map(
      ([, path]) => path,
    );
    expect(
      imports.filter((path) => /\/(encounters\/(?!types)|npcs\/|training\/)/.test(path)),
      file,
    ).toEqual([]);
  }
});
