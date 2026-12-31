// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CombatContent } from '../../../../components/GamePanel/CombatContent';
import type { ObjTypeLoader } from '../../../../rs/config/objtype/ObjTypeLoader';
import { REAL_CACHE_TEST_TIMEOUT_MS } from '../../../../test/helpers/real-cache';
import { setStorageNamespace } from '../../../../util/storage';
import { type FakeFrame, FakeHost } from '../../../__tests__/fakeHost';
import { engineFor, itemStatsAvailable, loadItemStats, saveArena } from '../../../__tests__/testEngine';
import { type TrainingControls, TrainingStrip } from '../../../components/TrainingStrip';
import { TrainingSession } from '../../../session';
import { variationsOf } from '../../../tech';
import eastLap from '../shadow-east-lap.tech';
import westLap from '../shadow-west-lap.tech';

/**
 * Guided's holds on the Shadow's two style switches, against the real combat tab: the button the hold
 * names is the one the tab draws for the weapon the learner wears, and pressing it answers the hold.
 */

const SHADOW = 27275;

let itemStats: ObjTypeLoader | null = null;
beforeAll(async () => {
  if (itemStatsAvailable()) itemStats = await loadItemStats();
}, REAL_CACHE_TEST_TIMEOUT_MS);
let restoreArena: () => void = () => {};
beforeEach(() => {
  restoreArena = saveArena();
  setStorageNamespace('');
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  restoreArena();
  localStorage.clear();
});

describe.skipIf(!itemStatsAvailable())('the style switches in Guided', () => {
  it.each([westLap, eastLap].map((lesson) => [lesson.id, lesson] as const))(
    '%s: Longrange, back to Accurate and Longrange again, each by its own button',
    async (_id, lesson) => {
      const host = new FakeHost(engineFor(variationsOf(lesson)[0], itemStats));
      const session = new TrainingSession<FakeFrame>(lesson, host, 'guided');
      const view = () => session.getSnapshot();
      await host.settle();
      session.start();

      const switches: [string, string][] = [];
      for (let holds = 0; switches.length < 3; holds++) {
        if (holds > 60) throw new Error(`only ${switches.length} switches asked for`);
        // It clicks only while the fight is held, so every other step holds too.
        for (let ticks = 0; ticks < 20 && host.tick(); ticks++);
        expect(view().phase).toBe('holding');
        const hold = view().guided!.hold!;
        const { target } = hold;
        if (target?.kind !== 'attack-style') {
          host.learner(session.getHeldInputs()![0].input);
          expect(view().guided!.hold, hold.prompt).toBeNull();
          continue;
        }
        const { playerEquipment, selectedAttackStyleIndex = 0 } = host.engine.getState();
        expect(playerEquipment.weapon).toBe(SHADOW);
        const press = vi.fn((index: number) =>
          host.learner({ kind: 'action', action: { type: 'attackStyleChange', index } }),
        );
        render(
          <>
            <TrainingStrip controls={{} as TrainingControls} view={view()} onLessons={() => {}} openTab="combat" />
            <CombatContent
              weaponId={playerEquipment.weapon}
              selectedAttackStyleIndex={selectedAttackStyleIndex}
              onAttackStyleChange={press}
              pickerStyleIndex={null}
              onPickerStyleIndexChange={() => {}}
            />
          </>,
        );
        // The strip names it and shows its icon; the tab has one button of that name, with that icon.
        const named = screen.getByText(`Click ${target.name}.`);
        const button = screen.getByText(target.name, { selector: 'button *' }).closest('button')!;
        const icon = named.closest('.ts-target')!.querySelector('canvas')!.dataset.src;
        expect(button.querySelector('canvas[data-src*="combat-styles"]')).toHaveAttribute('data-src', icon);
        // It is the other style: not the one already chosen.
        expect(button.dataset.attackStyle).not.toBe(String(selectedAttackStyleIndex));
        const from = document.querySelector(`button[data-attack-style="${selectedAttackStyleIndex}"]`)!;
        switches.push([from.textContent!, target.name]);
        fireEvent.mouseDown(button, { button: 0 });
        expect(press).toHaveBeenCalledTimes(1);
        expect(view().guided!.hold).toBeNull();
        cleanup();
      }
      expect(switches).toEqual([
        ['Accurate', 'Longrange'],
        ['Longrange', 'Accurate'],
        ['Accurate', 'Longrange'],
      ]);
    },
    REAL_CACHE_TEST_TIMEOUT_MS,
  );
});
