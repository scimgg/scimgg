import type { GearSet } from '../../../core/partners/controller';
import type { OptionSpecs } from '../../../core/partners/params';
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
const MAUL: GearSet = {
  worn: { ...{ weapon: 21003 }, ...MELEE_ARMOR }, // Elder maul
  attack: { attackRange: 1, attackSpeed: 6, meleeReach: 'cardinal' },
};
/** What its special attack takes. */
const MAUL_ENERGY = 50;
const MAGIC: GearSet = {
  worn: { ...{ weapon: 27275 }, ...MAGIC_ARMOR }, // Tumeken's shadow
  attack: { attackRange: 10, attackSpeed: 5, meleeReach: 'cardinal' },
};

const MELEE_HAND_OPTIONS = {
  meleeHandFirst: {
    label: 'Melee Hand First',
    about:
      'Specs and melees the Melee Hand until it clenches. In a duo, or when off, it mages the Mage Hand until it dies.',
    // As recorded players of this role mostly do.
    default: true,
  },
} as const satisfies OptionSpecs;

export const olmMeleeHand = partnerStrategy<OlmPartnerView, typeof OLM_PARAMS, typeof MELEE_HAND_OPTIONS>({
  id: 'olm-melee-hand',
  label: 'Melee Hand',
  about: 'Attacks the Melee Hand from the far side, and the Mage Hand while the Melee Hand is clenched.',
  loadout: olmLoadout(PRESET, MAUL.worn),
  options: MELEE_HAND_OPTIONS,
  params: OLM_PARAMS,
  switchesTo: () => [MAUL, MELEE, MAGIC, RANGED],
  create: (params, { meleeHandFirst }) =>
    olmFighter(
      {
        goal: (view) => {
          const part = partFor(view, meleeHandFirst && !inDuo(view) ? 'melee' : 'mage', params);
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
        // Only until its first swing of the Scythe: what comes back after that is kept for the next hand.
        special: ({ meleeHandFresh, self }, goal) =>
          goal === OLM_LEFT_CLAW_ACTOR_ID && meleeHandFresh && self.special.energy >= MAUL_ENERGY ? MAUL : null,
        stands: (view, goal) => (staysPut(view) ? beside(view) : crossing(view, goal)),
      },
      params,
    ),
});

/**
 * In a duo, one player on each side is a tie, which goes to the hand that took more damage. The Scythe on the Melee Hand
 * would win it and keep him from turning to the Mage Hand's side, so both hit the Mage Hand first, as recorded duos do.
 * It goes by who is alive.
 */
const inDuo = ({ party }: OlmPartnerView): boolean => party.filter(({ alive }) => alive).length === 1;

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
