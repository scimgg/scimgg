import type { GameEvent } from '../../../core/events/types';
import type { PartnerState } from '../../../types/simulation';

/** A standing partner, unhurt and idle, on (20, 20). */
export function partnerState(overrides: Partial<PartnerState> = {}): PartnerState {
  return {
    id: 'partner:1',
    roleId: 'mage',
    label: 'Mage',
    alive: true,
    hp: 99,
    maxHp: 99,
    position: [20, 20],
    previousPosition: overrides.position ?? [20, 20],
    movementPath: [],
    facingAngle: 0,
    isMoving: false,
    isRunning: false,
    equipment: {},
    activePrayer: null,
    attackTarget: null,
    ...overrides,
  };
}

/** The partner after walking (or, with two tiles, running) `path` from where it stood. */
export function moved(from: PartnerState, path: [number, number][], facingAngle: number): PartnerState {
  return {
    ...from,
    previousPosition: from.position,
    position: path[path.length - 1],
    movementPath: path,
    facingAngle,
    isMoving: true,
    isRunning: path.length > 1,
    forcedMove: undefined,
  };
}

/** The partner a tick later, having stood still. */
export function stood(from: PartnerState, overrides: Partial<PartnerState> = {}): PartnerState {
  return {
    ...from,
    previousPosition: from.position,
    movementPath: [],
    isMoving: false,
    isRunning: false,
    forcedMove: undefined,
    ...overrides,
  };
}

let eventId = 0;
export const partnerEvent = (tick: number, event: Record<string, unknown> & { type: string }): GameEvent =>
  ({ eventId: ++eventId, tick, ...event }) as GameEvent;
