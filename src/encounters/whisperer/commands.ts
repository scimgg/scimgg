import type { SpecialKind } from './constants';

/** Debug: starts one of her attacks now, whatever is under way. */
export interface WhispererCommand {
  readonly encounter: 'whisperer';
  readonly type: 'trigger';
  readonly attack: SpecialKind | 'volley' | 'tentacles' | 'bind' | 'enrage';
}

export const WHISPERER_TRIGGERS: readonly { readonly attack: WhispererCommand['attack']; readonly label: string }[] = [
  { attack: 'screech', label: 'Screech' },
  { attack: 'souls', label: 'Soul Siphon' },
  { attack: 'seeds', label: 'Corrupted Seeds' },
  { attack: 'volley', label: 'Volley' },
  { attack: 'tentacles', label: 'Tentacles' },
  { attack: 'bind', label: 'Bind' },
  { attack: 'enrage', label: 'Enrage' },
];
