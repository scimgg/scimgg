import type { DebugActionInfo } from '../../core/encounters/types';
import type { OlmPhase, PrayerSphereType } from './constants';

export type GreatOlmEncounterCommand =
  | { readonly encounter: 'great_olm'; readonly type: 'trigger-prayer-sphere'; readonly sphere: PrayerSphereType }
  | { readonly encounter: 'great_olm'; readonly type: 'jump-phase'; readonly phase: OlmPhase };

export const GREAT_OLM_DEBUG_ACTIONS: readonly DebugActionInfo[] = [
  { command: { encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'magic' }, label: 'Magic Sphere' },
  { command: { encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'range' }, label: 'Ranged Sphere' },
  { command: { encounter: 'great_olm', type: 'trigger-prayer-sphere', sphere: 'melee' }, label: 'Melee Sphere' },
  { command: { encounter: 'great_olm', type: 'jump-phase', phase: 3 }, label: 'Jump to Phase 3' },
  { command: { encounter: 'great_olm', type: 'jump-phase', phase: 'head' }, label: 'Jump to Head Phase' },
];
