import type { InfernoCommand } from '../../encounters/inferno/commands';
import type { SolHereditEncounterCommand } from '../../encounters/solHeredit/commands';
import type { YamaEncounterCommand } from '../../encounters/yamaP3/commands';
import type { ZukEncounterCommand } from '../../encounters/zuk/commands';
import type { ZulrahEncounterCommand } from '../../encounters/zulrah/commands';

export type EncounterCommand =
  | YamaEncounterCommand
  | ZukEncounterCommand
  | SolHereditEncounterCommand
  | InfernoCommand
  | ZulrahEncounterCommand;
