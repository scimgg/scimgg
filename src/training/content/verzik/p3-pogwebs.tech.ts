import { isCoreEvent } from '../../../core/events/types';
import { PLAYER_ACTOR_ID } from '../../../core/players/playerIds';
import { RAID_SCALE_KEY } from '../../../encounters/raidScale';
import { VERZIK_PHASE_THREE_ID } from '../../../encounters/verzik/constants';
import { ENRAGE_INTERVAL } from '../../../encounters/verzik/hazards';
import type { Hazard, OffsetInput, TakeInput } from '../../model';
import { beforeOffset, decision, tech, walkTo } from '../../tech';
import { attackApplies, scytheLoadout } from './binding';
import { ATTACK, herAttack, meleeRisk, openers, prayer, swingCheck, tankMeasures, tornado, web } from './phase3';
import { pogtankLoop, RHYTHM_LAP } from './pogtankLoop';
import {
  direction,
  HER,
  hitFrom,
  type RunEnd,
  runPrefix,
  SECOND_WEST,
  WEB_TILES,
  webRunAim,
  webSituation,
} from './webs';

/** The learner arrives on the west side for the second time as the lesson starts. */
const START = SECOND_WEST - 1;
/** The next swing of the run, from the north, is the claws': they are a tick faster, so the Scythe follows in four. */
const CLAW_HIT = SECOND_WEST + 5;
const loop = pogtankLoop({
  start: START,
  first: CLAW_HIT + 4,
  count: 5,
  at: HER,
  beforeHerAttack: {
    missed: 'You missed your first Scythe swing after the claws. Switch back as you run to the northeast corner.',
  },
  says: [
    { click: 'This swing comes before her first attack.' },
    { click: 'From here, you swing as she attacks.' },
    RHYTHM_LAP,
  ],
});
const within = loop.swings.at(-1)! - START;

const WEBS_LESSON = { practicedIn: 'verzik-p3-webs' };
const LOOP_LESSON = { practicedIn: 'verzik-p3-pogtank' };
const loopHazards: Hazard[] = [meleeRisk, tornado].map((hazard) => ({ ...hazard, ...LOOP_LESSON }));

const CLAWS = 13652;
const slot = scytheLoadout.inventory.findIndex((item) => item?.id === CLAWS);
const equip = (itemId: number): TakeInput => ({
  kind: 'action',
  action: { type: 'equipFromInventory', inventoryIndex: slot, itemId, slot: 'weapon' },
});

const westSwing = {
  ...hitFrom('west', swingCheck('West swing', 'You missed the second west swing with your Scythe.', SECOND_WEST)),
  ...WEBS_LESSON,
};
const clawHit = hitFrom('north', {
  name: 'Claw hit',
  observe: (sample) => {
    if (sample.tick !== CLAW_HIT) return null;
    const clawed = sample.events.some(
      (event) =>
        isCoreEvent(event, 'attack_started') &&
        event.sourceId === PLAYER_ACTOR_ID &&
        event.targetId === VERZIK_PHASE_THREE_ID &&
        event.weaponId === CLAWS,
    );
    return clawed
      ? { passed: true }
      : {
          passed: false,
          reason: 'You missed the claw hit on the north side. Equip your claws as you run to the Turn tile.',
        };
  },
});
const RUN_END: RunEnd = {
  hit: CLAW_HIT,
  side: 'north',
  corner: [
    [28, 27],
    [27, 27],
    [27, 28],
  ],
};

const at = (tick: number, input: TakeInput) => beforeOffset(tick - START, input);
const intoPogtank: OffsetInput[] = [
  decision('Click Verzik from the west.', at(SECOND_WEST, ATTACK), 'Run to the Turn tile.'),
  decision('Run to the Turn tile.', at(SECOND_WEST + 1, walkTo(WEB_TILES.northwest)), null),
  decision('Switch to your dragon claws.', at(SECOND_WEST + 2, equip(CLAWS)), 'Claws on: they save you a tick.'),
  decision('Run to the Claw tile.', at(SECOND_WEST + 3, walkTo(WEB_TILES.north)), null),
  // Guided takes the hit with or without it.
  at(CLAW_HIT, { kind: 'action', action: { type: 'specialAttackToggle' } }),
  decision('Click Verzik with your claws.', at(CLAW_HIT, ATTACK), 'A spec or normal hit works.'),
  decision('Run to the NE tile.', at(CLAW_HIT + 1, walkTo(loop.corners[0])), null),
  decision(
    'Switch back to your Scythe.',
    at(CLAW_HIT + 2, equip(scytheLoadout.equipment.weapon!)),
    'Scythe back on, then under.',
  ),
];
const worlds = openers({
  sectionId: 'pogwebs',
  route: [...intoPogtank, ...loop.example],
  attacks: loop.swings.slice(1).map((tick) => tick - START),
  situation: (seed) =>
    webSituation({
      seed,
      hp: '21',
      mechanics: { [RAID_SCALE_KEY]: '5' },
      prefix: runPrefix(START - 1),
      throughTick: START - 1,
    }),
  range: { seed: 5, shots: 'rmm' },
  magic: { seed: 2, shots: 'mmm' },
});

export default tech({
  id: 'verzik-p3-pogwebs',
  title: 'Pogwebs into Pogtank',
  goalVersion: 1,
  purpose: 'method',
  topic: 'Pogwebs',
  buildsOn: 'verzik-p3-pogtank',
  pauseAfterAttempt: true,
  about:
    'The tornadoes are already out. Take your second swing on the west side, use claws on the north side, then run one Pogtank lap.',
  teaching: { focus: 'Switch to your claws for the north hit. Switch back to your Scythe before you go under her.' },
  evidence: [
    'docs/encounters/verzik-facts-spec.md#pogwebs-lesson',
    'docs/encounters/verzik-facts-spec.md#tornadoes',
    'src/training/content/verzik/__tests__/pogtank.test.ts',
  ],
  situation: worlds[0].situation,
  variations: worlds,
  count: { starts: herAttack, length: ENRAGE_INTERVAL },
  // The run turns a tile outside the corner the loop later uses, so the two have names of their own.
  markers: {
    places: [WEB_TILES.west, WEB_TILES.northwest, WEB_TILES.north, ...loop.corners],
    placeLabels: ['West', 'Turn', 'Claw', 'NE', 'SE', 'SW', 'NW'],
  },
  tips: loop.tips,
  comparability: loop.comparability,
  guidance: {
    applies: attackApplies,
    groundClickAim: (beat) => {
      const { decision: prompt, input } = beat.input;
      return input.kind === 'walk' && beat.offset < CLAW_HIT - START
        ? webRunAim(beat.sample, prompt!, clawHit.name, RUN_END)
        : loop.aim(beat);
    },
  },
  sections: [
    {
      id: 'pogwebs',
      name: 'Claw hit and one lap',
      start: { name: 'the second west hit', within: 1, matches: ({ tick }) => tick === START },
      example: worlds[0].example.pogwebs,
      goal: {
        expect: [westSwing, clawHit, ...loop.checks.map((check) => ({ ...check, ...LOOP_LESSON })), prayer(within)],
        avoid: [{ ...direction, ...WEBS_LESSON }, { ...web, ...WEBS_LESSON }, ...loopHazards, loop.moved],
        checkpoints: [],
        measures: tankMeasures,
        within,
        timeout: 'Swing your Scythe every five ticks.',
      },
    },
  ],
});
