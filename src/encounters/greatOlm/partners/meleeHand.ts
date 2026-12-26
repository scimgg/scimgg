import type { GearSet } from '../../../core/partners/controller';
import { partnerStrategy } from '../../../core/partners/partner';
import { EQUIPMENT_PRESETS } from '../../../data/playerPresets';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import { OLM_ARENA_RECT } from '../constants';
import { crossing } from './crossing';
import type { OlmGroundPlan } from './ground';
import { ROW_OFFSET } from './headPlan';
import {
  handStands,
  isLow,
  MAGIC_ARMOR,
  MELEE_ARMOR,
  meleeHandShut,
  OLM_PARAMS,
  olmFighter,
  olmLoadout,
  olmTile,
  partFor,
  placeOf,
  RANGED,
} from './tactics';
import type { OlmPartnerView } from './view';

/** The Wiki's `Max (Shadow)` Olm set: its scythe and its staff are what recorded players of this role hold most. */
const PRESET = EQUIPMENT_PRESETS.great_olm.max_shadow_tbow;
const MELEE: GearSet = {
  worn: { ...{ weapon: 22325 }, ...MELEE_ARMOR }, // Scythe of vitur
  attack: { attackRange: 1, attackSpeed: 5, meleeReach: 'cardinal' },
};
const MAGIC: GearSet = {
  worn: { ...{ weapon: 27275 }, ...MAGIC_ARMOR }, // Tumeken's shadow
  attack: { attackRange: 10, attackSpeed: 5, meleeReach: 'cardinal' },
};

export const olmMeleeHand = partnerStrategy<OlmPartnerView, typeof OLM_PARAMS, Record<never, never>>({
  id: 'olm-melee-hand',
  label: 'Melee Hand',
  about: 'Attacks the Melee Hand from the far side. Switches to the Mage Hand when the Melee Hand clenches.',
  loadout: olmLoadout(PRESET, MELEE.worn),
  params: OLM_PARAMS,
  switchesTo: () => [MELEE, MAGIC, RANGED],
  create: (params) =>
    olmFighter(
      {
        goal: (view) => {
          const part = partFor(view, 'melee', params);
          // Shut, the hand is left alone: the Mage Hand has the swings, unless P3 is waiting to finish both.
          const helps =
            part === OLM_LEFT_CLAW_ACTOR_ID &&
            meleeHandShut(view) &&
            handStands(view, 'mage') &&
            !(view.phase === 3 && isLow(view, 'mage', params));
          return helps ? OLM_RIGHT_CLAW_ACTOR_ID : part;
        },
        gear: {
          [OLM_LEFT_CLAW_ACTOR_ID]: MELEE,
          [OLM_RIGHT_CLAW_ACTOR_ID]: MAGIC,
          [OLM_HEAD_ACTOR_ID]: RANGED,
        },
        stands: (view, goal) => (staysPut(view) ? beside(view) : crossing(view, goal)),
      },
      params,
    ),
});

/**
 * With a runner to lead him, this player stays where it is and takes the attack that comes each loop, as recorded ones
 * do. With nobody to, he would look its way for good and hit it with everything: then it crosses between its swings, as
 * a runner on this hand does. So it does in the Head Phase, with no hand to stand beside and a bow that reaches from
 * anywhere.
 */
const staysPut = ({ led, phase }: OlmPartnerView): boolean => led && phase !== 'head';

/**
 * The nearest row he does not see looking to the middle, so that this player neither draws him nor meets the runners.
 * Recorded ones stand a row further as often, but on the west wall lightning starts there, with no time to step off it.
 */
const ROW = ROW_OFFSET.meleeFar;

/** On the far half of the Melee Hand, from where the staff reaches the Mage Hand too. */
function beside(view: OlmPartnerView): OlmGroundPlan {
  const [homeX, homeY] = view.side === null ? [32 + placeOf(view), OLM_ARENA_RECT.centerY] : olmTile(view.side, 0, ROW);
  return { missed: () => 0, distaste: ([x, y]) => Math.max(Math.abs(x - homeX), Math.abs(y - homeY)) };
}
