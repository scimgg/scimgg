import type { SpecialKind } from './constants';

/** Practice: starts one of her attacks on her next turn (`WhispererEncounter.takeTriggered`). */
export interface WhispererEncounterCommand {
  readonly encounter: 'whisperer';
  readonly type: 'trigger';
  readonly attack: SpecialKind | 'volley' | 'tentacles' | 'bind' | 'enrage';
}

export const WHISPERER_DEBUG_ACTIONS: readonly {
  readonly command: WhispererEncounterCommand;
  readonly label: string;
}[] = [
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'screech' }, label: 'Screech' },
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'souls' }, label: 'Soul Siphon' },
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'seeds' }, label: 'Corrupted Seeds' },
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'volley' }, label: 'Volley' },
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'tentacles' }, label: 'Tentacles' },
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'bind' }, label: 'Bind' },
  { command: { encounter: 'whisperer', type: 'trigger', attack: 'enrage' }, label: 'Enrage' },
];
