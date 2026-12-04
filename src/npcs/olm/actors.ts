import type { NpcActor } from '../../core/actors/NpcActor';
import { createNpcDefinition } from '../../core/npcs';
import { getMonsterFormulaStats, getMonsterHp } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';
import {
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_NPC_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_NPC_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_NPC_ID,
  OLM_SIZE,
} from './constants';

const OLM_HEAD_FALLBACK_HP = 800;
const OLM_CLAW_FALLBACK_HP = 600;

/**
 * The Wiki's infobox versions for a normal raid. Each part's page lists Normal and Challenge Mode
 * under the same NPC ids (`7551,7554`, `7552,7555`, `7550,7553`), and `monsters.json` keeps the
 * Bucket API's row order, which puts the head's Challenge Mode row first, so an id alone would pick
 * Challenge Mode stats.
 */
const OLM_WIKI_VERSION = {
  head: 'Head (Normal)',
  leftClaw: 'Left claw (Normal)',
  rightClaw: 'Right claw (Normal)',
} as const;

const NO_NPC_ANIMATIONS = {
  idle: null,
  walk: null,
  run: null,
  attack: null,
  death: null,
} as const;

const makeOlmDef = (id: string) => createNpcDefinition<object, undefined>({ id, move: false });

export const olmHeadDefinition = makeOlmDef('olm_head');
export const olmLeftClawDefinition = makeOlmDef('olm_left_claw');
export const olmRightClawDefinition = makeOlmDef('olm_right_claw');

export interface CreateOlmPartOptions {
  readonly position: Coordinate;
  readonly facingAngle: number;
  readonly addedTick: number;
  readonly hp?: number;
  readonly untargetable?: true;
  /** First tick the player may target the part (a rising or regained part is not attackable at once). */
  readonly targetableFromTick?: number;
}

function makeOlmActor(params: {
  readonly id: string;
  readonly npcTypeId: number;
  readonly wikiVersion: string;
  readonly archetypeId: string;
  readonly role: NpcActor['role'];
  readonly size: number;
  readonly defaultHp: number;
  readonly attackRange: number;
  readonly attackStyle: NpcActor['combat']['attackStyle'];
  readonly options: CreateOlmPartOptions;
}): NpcActor {
  const { id, npcTypeId, wikiVersion, archetypeId, role, size, defaultHp, attackRange, attackStyle, options } = params;
  const maxHp = getMonsterHp(npcTypeId) ?? defaultHp;
  const hp = options.hp === undefined ? maxHp : Math.max(0, Math.min(maxHp, options.hp));
  return {
    id,
    kind: 'npc',
    npcTypeId,
    archetypeId,
    role,
    position: [...options.position],
    previousPosition: [...options.position],
    size,
    facing: options.facingAngle,
    lockedFacing: options.facingAngle,
    vitals: { hp, maxHp },
    alive: hp > 0,
    ...(options.untargetable ? { untargetable: true as const } : {}),
    ...(options.targetableFromTick === undefined ? {} : { targetableFromTick: options.targetableFromTick }),
    combat: {
      attackSpeed: 4,
      attackRange,
      attackStyle,
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { ...NO_NPC_ANIMATIONS },
    },
    formulaStats: getMonsterFormulaStats(npcTypeId, wikiVersion),
    history: new Map([[options.addedTick, [...options.position] as Coordinate]]),
    spawnTick: options.addedTick,
  };
}

export function createOlmHeadActor(options: CreateOlmPartOptions): NpcActor {
  return olmHeadDefinition.createActor(
    makeOlmActor({
      id: OLM_HEAD_ACTOR_ID,
      npcTypeId: OLM_HEAD_NPC_ID,
      wikiVersion: OLM_WIKI_VERSION.head,
      archetypeId: 'olm_head',
      role: 'boss',
      size: OLM_SIZE,
      defaultHp: OLM_HEAD_FALLBACK_HP,
      attackRange: 20,
      attackStyle: 'magic',
      options,
    }),
    {},
  );
}

/** Sent instead of an attack while the claw is clenched (the encounter sets its attack block). */
export const OLM_CLENCHED_CLAW_ATTACK_MESSAGE =
  'The Great Olm is currently protecting its left claw! You cannot see a way to attack it successfully.';

export function createOlmLeftClawActor(options: CreateOlmPartOptions): NpcActor {
  return olmLeftClawDefinition.createActor(
    {
      ...makeOlmActor({
        id: OLM_LEFT_CLAW_ACTOR_ID,
        npcTypeId: OLM_LEFT_CLAW_NPC_ID,
        wikiVersion: OLM_WIKI_VERSION.leftClaw,
        archetypeId: 'olm_left_claw',
        role: 'minion',
        size: OLM_SIZE,
        defaultHp: OLM_CLAW_FALLBACK_HP,
        attackRange: 20,
        attackStyle: 'magic',
        options,
      }),
      attackBlockedMessage: OLM_CLENCHED_CLAW_ATTACK_MESSAGE,
    },
    {},
  );
}

export function createOlmRightClawActor(options: CreateOlmPartOptions): NpcActor {
  return olmRightClawDefinition.createActor(
    makeOlmActor({
      id: OLM_RIGHT_CLAW_ACTOR_ID,
      npcTypeId: OLM_RIGHT_CLAW_NPC_ID,
      wikiVersion: OLM_WIKI_VERSION.rightClaw,
      archetypeId: 'olm_right_claw',
      role: 'minion',
      size: OLM_SIZE,
      defaultHp: OLM_CLAW_FALLBACK_HP,
      attackRange: 20,
      attackStyle: 'magic',
      options,
    }),
    {},
  );
}
