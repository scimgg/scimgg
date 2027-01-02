import type { NpcActor } from '../../core/actors/NpcActor';
import { createNpcDefinition } from '../../core/npcs';
import { getMonsterFormulaStats, getMonsterHp, requireMonsterFormulaStats } from '../../data/monsterData';
import type { Coordinate } from '../../types/simulation';
import {
  OLM_FIRE_WALL_NPC_ID,
  OLM_HEAD_ACTOR_ID,
  OLM_HEAD_NPC_ID,
  OLM_LEFT_CLAW_ACTOR_ID,
  OLM_LEFT_CLAW_NPC_ID,
  OLM_LEFT_CLAW_REGEN_ACTOR_ID,
  OLM_LEFT_CLAW_REGEN_NPC_ID,
  OLM_RIGHT_CLAW_ACTOR_ID,
  OLM_RIGHT_CLAW_NPC_ID,
  OLM_RIGHT_CLAW_REGEN_ACTOR_ID,
  OLM_RIGHT_CLAW_REGEN_NPC_ID,
  OLM_SIZE,
} from './constants';
import { type OlmPart, olmScaledHp, olmScaledLevels } from './scaling';

const OLM_HEAD_FALLBACK_HP = 800;
const OLM_CLAW_FALLBACK_HP = 600;

/**
 * The Wiki's infobox versions for a normal raid. Each part's page lists Normal and Challenge Mode
 * under the same NPC ids (`7551,7554`, `7552,7555`, `7550,7553`), and `monsters.json` keeps the
 * Bucket API's row order, which puts the head's Challenge Mode row first, so an id alone would pick
 * Challenge Mode stats.
 */
const OLM_WIKI_VERSION: Readonly<Record<OlmPart, string>> = {
  head: 'Head (Normal)',
  leftClaw: 'Left claw (Normal)',
  rightClaw: 'Right claw (Normal)',
};

const NO_NPC_ANIMATIONS = {
  idle: null,
  walk: null,
  run: null,
  attack: null,
  death: null,
} as const;

/**
 * A part's death is processed by the shared hit-queue rule (`src/core/npcDeath.ts`): on the lethal
 * tick K when another hit follows the lethal one or is still queued, otherwise on K+1. Its fall seq
 * starts then (great-olm-facts-spec.md): 54/54 recorded claw deaths with a splat after the lethal one
 * fall on K, and 31/32 with nothing in flight fall on K+1; the head's at its death likewise.
 */
const makeOlmDef = (id: string) => createNpcDefinition<object, undefined>({ id, move: false, deathPolicy: 'queued' });

export const olmHeadDefinition = makeOlmDef('olm_head');
export const olmLeftClawDefinition = makeOlmDef('olm_left_claw');
export const olmRightClawDefinition = makeOlmDef('olm_right_claw');
export const olmFireWallDefinition = makeOlmDef('olm_fire_wall');

export interface CreateOlmPartOptions {
  readonly position: Coordinate;
  readonly facingAngle: number;
  readonly addedTick: number;
  readonly hp?: number;
  readonly untargetable?: true;
  /** The raid scale he is sized for (`scaling.ts`); 1 when absent. */
  readonly raidScale?: number;
  /** First tick the player may target the part (a rising or regained part is not attackable at once). */
  readonly targetableFromTick?: number;
}

function makeOlmActor(params: {
  readonly id: string;
  readonly npcTypeId: number;
  /** Absent for a fire wall, which has no stats of its own to scale. */
  readonly part?: OlmPart;
  readonly archetypeId: string;
  readonly role: NpcActor['role'];
  /** A claw's death ends a phase, so Infinite Boss Health holds the claws with the head. */
  readonly bossHealth?: true;
  readonly size: number;
  readonly defaultHp: number;
  readonly attackRange: number;
  readonly attackStyle: NpcActor['combat']['attackStyle'];
  readonly options: CreateOlmPartOptions;
}): NpcActor {
  const { id, npcTypeId, part, archetypeId, role, size, defaultHp, attackRange, attackStyle, options } = params;
  const raidScale = options.raidScale ?? 1;
  const maxHp = olmScaledHp(getMonsterHp(npcTypeId) ?? defaultHp, raidScale);
  const formulaStats = part && getMonsterFormulaStats(npcTypeId, OLM_WIKI_VERSION[part]);
  const hp = options.hp === undefined ? maxHp : Math.max(0, Math.min(maxHp, options.hp));
  return {
    id,
    kind: 'npc',
    npcTypeId,
    archetypeId,
    role,
    ...(params.bossHealth ? { bossHealth: true } : {}),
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
    formulaStats: formulaStats && {
      ...formulaStats,
      levels: olmScaledLevels(
        part,
        formulaStats.levels,
        raidScale,
        requireMonsterFormulaStats(OLM_LEFT_CLAW_NPC_ID, OLM_WIKI_VERSION.leftClaw).levels.magic,
      ),
    },
    history: new Map([[options.addedTick, [...options.position] as Coordinate]]),
    spawnTick: options.addedTick,
  };
}

export function createOlmHeadActor(options: CreateOlmPartOptions): NpcActor {
  return olmHeadDefinition.createActor(
    makeOlmActor({
      id: OLM_HEAD_ACTOR_ID,
      npcTypeId: OLM_HEAD_NPC_ID,
      part: 'head',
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
        part: 'leftClaw',
        archetypeId: 'olm_left_claw',
        role: 'minion',
        bossHealth: true,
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
      part: 'rightClaw',
      archetypeId: 'olm_right_claw',
      role: 'minion',
      bossHealth: true,
      size: OLM_SIZE,
      defaultHp: OLM_CLAW_FALLBACK_HP,
      attackRange: 20,
      attackStyle: 'magic',
      options,
    }),
    {},
  );
}

/**
 * The bar over a P3 hand that is down, filling until the hand comes back (`filled` of `window`
 * ticks). Scenery: never targetable or attackable, and no part of the fight's HP.
 */
export function createOlmClawRegenActor(
  hand: 'left' | 'right',
  options: Pick<CreateOlmPartOptions, 'position' | 'facingAngle' | 'addedTick'>,
  filled: number,
  window: number,
): NpcActor {
  return {
    id: hand === 'left' ? OLM_LEFT_CLAW_REGEN_ACTOR_ID : OLM_RIGHT_CLAW_REGEN_ACTOR_ID,
    kind: 'npc',
    npcTypeId: hand === 'left' ? OLM_LEFT_CLAW_REGEN_NPC_ID : OLM_RIGHT_CLAW_REGEN_NPC_ID,
    archetypeId: 'olm_claw_regen',
    role: 'npc',
    position: [...options.position],
    previousPosition: [...options.position],
    size: OLM_SIZE,
    facing: options.facingAngle,
    lockedFacing: options.facingAngle,
    vitals: { hp: 1, maxHp: 1 },
    alive: true,
    untargetable: true,
    blocksNpcMovement: false,
    alwaysShowHealthBar: true,
    healthBarWhenUntargetable: true,
    healthBarVitals: { hp: filled, maxHp: window },
    combat: {
      attackSpeed: 4,
      attackRange: 0,
      attackStyle: 'typeless',
      nextActionTick: 0,
      lastAttackTick: null,
      targetId: null,
      animations: { ...NO_NPC_ANIMATIONS },
    },
    history: new Map([[options.addedTick, [...options.position] as Coordinate]]),
    spawnTick: options.addedTick,
  };
}

export function createOlmFireWallActor(id: string, position: Coordinate, addedTick: number): NpcActor {
  return olmFireWallDefinition.createActor(
    makeOlmActor({
      id,
      npcTypeId: OLM_FIRE_WALL_NPC_ID,
      archetypeId: 'olm_fire_wall',
      role: 'npc',
      size: 1,
      defaultHp: 1,
      attackRange: 0,
      attackStyle: 'typeless',
      options: { position, facingAngle: 0, addedTick, hp: 1 },
    }),
    {},
  );
}
