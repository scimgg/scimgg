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
}

function makeOlmActor(params: {
  readonly id: string;
  readonly npcTypeId: number;
  readonly archetypeId: string;
  readonly role: NpcActor['role'];
  readonly size: number;
  readonly defaultHp: number;
  readonly attackRange: number;
  readonly attackStyle: NpcActor['combat']['attackStyle'];
  readonly options: CreateOlmPartOptions;
}): NpcActor {
  const { id, npcTypeId, archetypeId, role, size, defaultHp, attackRange, attackStyle, options } = params;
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
    combat: {
      attackSpeed: 4,
      attackRange,
      attackStyle,
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { ...NO_NPC_ANIMATIONS },
    },
    formulaStats: getMonsterFormulaStats(npcTypeId),
    history: new Map([[options.addedTick, [...options.position] as Coordinate]]),
    spawnTick: options.addedTick,
  };
}

export function createOlmHeadActor(options: CreateOlmPartOptions): NpcActor {
  return olmHeadDefinition.createActor(
    makeOlmActor({
      id: OLM_HEAD_ACTOR_ID,
      npcTypeId: OLM_HEAD_NPC_ID,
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

export function createOlmLeftClawActor(options: CreateOlmPartOptions): NpcActor {
  return olmLeftClawDefinition.createActor(
    makeOlmActor({
      id: OLM_LEFT_CLAW_ACTOR_ID,
      npcTypeId: OLM_LEFT_CLAW_NPC_ID,
      archetypeId: 'olm_left_claw',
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

export function createOlmRightClawActor(options: CreateOlmPartOptions): NpcActor {
  return olmRightClawDefinition.createActor(
    makeOlmActor({
      id: OLM_RIGHT_CLAW_ACTOR_ID,
      npcTypeId: OLM_RIGHT_CLAW_NPC_ID,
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
