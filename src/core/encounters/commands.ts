import type { GreatOlmEncounterCommand } from '../../encounters/greatOlm/commands';
import type { InfernoCommand } from '../../encounters/inferno/commands';
import type { SolHereditEncounterCommand } from '../../encounters/solHeredit/commands';
import type { VerzikEncounterCommand } from '../../encounters/verzik/commands';
import type { WhispererEncounterCommand } from '../../encounters/whisperer/commands';
import type { XarpusEncounterCommand } from '../../encounters/xarpus/commands';
import type { YamaEncounterCommand } from '../../encounters/yamaP3/commands';
import type { ZukEncounterCommand } from '../../encounters/zuk/commands';

export type EncounterCommand =
  | YamaEncounterCommand
  | ZukEncounterCommand
  | SolHereditEncounterCommand
  | InfernoCommand
  | GreatOlmEncounterCommand
  | VerzikEncounterCommand
  | WhispererEncounterCommand
  | XarpusEncounterCommand;
