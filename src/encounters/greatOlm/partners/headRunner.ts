import type { GearSet } from '../../../core/partners/controller';
import type { OptionSpecs, ParamSpecs, ParamsOf } from '../../../core/partners/params';
import { partnerStrategy } from '../../../core/partners/partner';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import { isInOlmFov, OLM_CYCLE_STEP } from '../constants';
import { castsSpecials, crossing } from './crossing';
import { type OlmRow, olmRowOf } from './headPlan';
import { MAGIC_ARMOR, MELEE_ARMOR, OLM_PARAMS, olmFighter, olmLoadout, partFor, RANGED } from './tactics';
import { comesBefore, isOlmAutoStep, type OlmPartnerView } from './view';

/** The Wiki's `Max (Sanguinesti)` Olm set: the staff is what recorded runners hold most. */
const PRESET = EQUIPMENT_PRESETS.great_olm.max_sang_tbow;
const MAGIC: GearSet = {
  worn: { ...{ weapon: 22323, shield: 27251 }, ...MAGIC_ARMOR }, // Sanguinesti staff, Elidinis' ward (f)
  attack: { attackRange: 9, attackSpeed: 4, meleeReach: 'cardinal' },
};
const MELEE: GearSet = {
  worn: { ...{ weapon: 22978, shield: 22322 }, ...MELEE_ARMOR }, // Dragon hunter lance, avernic defender
  attack: { attackRange: 1, attackSpeed: 4, meleeReach: 'cardinal' },
};

const RUNNER_PARAMS = {
  ...OLM_PARAMS,
  tankAtHp: { default: 45, min: 32, max: 90, about: 'Take a hit to set the head only from this HP up.' },
} as const satisfies ParamSpecs;
type RunnerParams = ParamsOf<typeof RUNNER_PARAMS>;

const RUNNER_OPTIONS = {
  setsHead: {
    label: 'Sets the Head',
    about: 'Takes one hit on the Mage Hand side before crossing to keep Olm facing that side.',
    // As a lone recorded runner does.
    default: true,
  },
} as const satisfies OptionSpecs;

export const olmHeadRunner = partnerStrategy<OlmPartnerView, typeof RUNNER_PARAMS, typeof RUNNER_OPTIONS>({
  id: 'olm-head-runner',
  label: 'Head Runner',
  about: 'Attacks the Mage Hand and crosses the room as the head turns.',
  // As a runner starts on the Mage Hand.
  loadout: olmLoadout(PRESET, MAGIC.worn),
  options: RUNNER_OPTIONS,
  params: RUNNER_PARAMS,
  switchesTo: () => [MAGIC, MELEE, RANGED],
  create: (params, { setsHead }) =>
    olmFighter(
      {
        goal: (view) => partFor(view, 'mage', params),
        gear: {
          [OLM_RIGHT_CLAW_ACTOR_ID]: MAGIC,
          [OLM_LEFT_CLAW_ACTOR_ID]: MELEE,
          [OLM_HEAD_ACTOR_ID]: RANGED,
        },
        stands: (view, goal) =>
          crossing(view, goal, setsHead && isSetter(view) && canTank(view, params) ? rowsToSet(view) : undefined),
      },
      params,
    ),
});

/** Fit to be hit by the next attack: it can be prayed against, and nothing else is about to hurt. */
function canTank({ self, head, burns, spheres, prayersFrom }: OlmPartnerView, { tankAtHp }: RunnerParams): boolean {
  return (
    head !== null &&
    self.hp >= tankAtHp &&
    self.prayerPoints > 0 &&
    prayersFrom <= head.actsOn &&
    !burns.some(({ id }) => id === self.id) &&
    !spheres.some(({ lands }) => lands >= head.actsOn - 1 && lands <= head.actsOn + 1)
  );
}

/**
 * One runner is enough to set the head, and every hit past the first is wasted. So a runner leaves it to anyone before
 * it in the roster, the user first, who stayed the last time and is there again. At a phase's first turn nobody has yet,
 * and all of them stay, as recorded runners do.
 */
function isSetter({ self, party, head, lastSetters }: OlmPartnerView): boolean {
  return !party.some(
    ({ id, alive, tile }) =>
      alive &&
      lastSetters.includes(id) &&
      comesBefore(id, self.id) &&
      head !== null &&
      isInOlmFov('LEFT', head.side, [tile[0], tile[1]]),
  );
}

/**
 * Where a runner setting the head has to be for his next action, or undefined where it is free. It stays on the Mage
 * Hand's side for the attack that is due once he has turned to it: seeing someone there he attacks and looks away only
 * on the action after, when everyone has gone. Then it crosses like the rest.
 *
 * That spares everyone the Melee Hand's special when he turned on `NULL`: he looks away on `SPECIAL`, seeing nobody.
 * Turned on `SPECIAL` itself, he would look away on `NULL` and be back on the others for the next, every loop. So then
 * it also waits out the `NULL`, on a row that can hold him, and if he stays the loop comes round right from there.
 */
function rowsToSet(view: OlmPartnerView): readonly OlmRow[] | undefined {
  const { head, self } = view;
  if (head === null || head.direction !== 'LEFT') return undefined;
  const here = olmRowOf(head.side, self.tile);
  if (here !== 'mageSide' && here !== 'centre') return undefined;
  if (isOlmAutoStep(head.step)) return ['centre', 'mageSide'];
  return head.step === OLM_CYCLE_STEP.NULL && castsSpecials(view) ? ['mageSide'] : undefined;
}
