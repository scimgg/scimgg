import { WhispererEncounter } from '../../WhispererEncounter';

/** Opens as she rises, as if the player had already disturbed the Odd Figure, so that ticks count from there. */
export class RisingWhisperer extends WhispererEncounter {
  protected override opensUndisturbed(): boolean {
    return false;
  }

  override getDefaultPlayerStart() {
    return super.getDefaultPlayerStart({ whispererStartPhase: 'screech' });
  }
}
