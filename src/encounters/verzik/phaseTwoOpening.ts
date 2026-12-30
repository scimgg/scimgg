import type { NpcActor } from '../../core/actors/NpcActor';
import type { EncounterContext, NpcMovementRequest } from '../../core/encounters/types';
import { createVerzikNpc } from '../../npcs/verzik/actors';
import type { Coordinate } from '../../types/simulation';
import { VERZIK_FOOTPRINT } from './constants';
import { emitVerzikDialogue } from './cues';
import { createPhaseTwoBoss } from './PhaseTwoCombat';

// Captures A–P place the flying form at the throne before it travels due south.
// L and N show all six pillar collapses. In most runs the northwest pillar is already down.
export const VERZIK_THRONE_DEPARTURE = { id: 'verzik-throne-departure', npcTypeId: 8371, pose: 8112 } as const;
export const VERZIK_THRONE = { id: 'verzik-throne', npcTypeId: 8380, position: [31, 36], size: 3 } as const;
export const VERZIK_THRONE_BRIDGE_HEIGHT = 96;
export const VERZIK_P2_OPENING_LINE = 'You think you can defeat me?';
export const VERZIK_FALLING_PILLAR = { npcTypeId: 8377, sequenceId: 8052 } as const;
export const VERZIK_PILLAR_RUBBLE = { npcTypeId: 8378, sequenceId: 8104 } as const;
export const VERZIK_PHASE_TWO_PLAYER_START: Coordinate = [
  VERZIK_FOOTPRINT.position[0] + VERZIK_FOOTPRINT.size + 1,
  VERZIK_FOOTPRINT.position[1] + 1,
];
// Its southwest Y from +0, on x 30: tob-normal-mage-packet-data-1.txt t2282–2292 and 248/248 Normal
// Mode transitions on Blert.io (Hard Mode agrees). The packet sends +1 to +3 as teleports, the last of
// them two tiles, and walks from +4. The sim has no NPC teleport presentation, so it draws them as steps.
const DEPARTURE_X = 30;
const DEPARTURE_Y = [35, 34, 33, 31, 30, 29, 28, 27, 26, 25, 24, 24, 24] as const;

const PILLARS = [
  [24, 17],
  [24, 23],
  [24, 29],
  [36, 17],
  [36, 23],
  [36, 29],
] as const;
const pillarId = (index: number) => `verzik-opening-pillar-${index}`;
export const VERZIK_PHASE_TWO_OPENING_IDS = [
  VERZIK_THRONE_DEPARTURE.id,
  VERZIK_THRONE.id,
  ...PILLARS.map((_, i) => pillarId(i)),
];

function scenery(id: string, npcTypeId: number, position: Coordinate, size: number, tick: number) {
  return {
    ...createVerzikNpc({ id, npcTypeId, position, size, hp: 1, tick }),
    untargetable: true as const,
    blocksNpcMovement: false,
  };
}

export function createPhaseTwoOpening() {
  return [
    scenery(VERZIK_THRONE_DEPARTURE.id, VERZIK_THRONE_DEPARTURE.npcTypeId, [DEPARTURE_X, DEPARTURE_Y[0]], 5, 0),
    scenery(VERZIK_THRONE.id, VERZIK_THRONE.npcTypeId, [...VERZIK_THRONE.position], VERZIK_THRONE.size, 0),
    ...PILLARS.map((tile, i) => scenery(pillarId(i), VERZIK_FALLING_PILLAR.npcTypeId, [...tile], 5, 0)),
  ];
}

/** The departing form's flight south to its morph tile, by tick since it appeared. */
export function moveThroneDeparture(npc: NpcActor, tick: number): NpcMovementRequest[] {
  const y = DEPARTURE_Y[tick - (npc.spawnTick ?? 0)];
  if (y === undefined || y >= npc.position[1]) return [];
  const path: Coordinate[] = [];
  for (let step = npc.position[1] - 1; step >= y; step--) path.push([npc.position[0], step]);
  return [{ npcId: npc.id, path }];
}

export function advancePhaseTwoOpening(ctx: EncounterContext, raidScale: number): void {
  switch (ctx.tick) {
    case 1:
      // A–P:t1 shows the line above the departing form, before the Phase 2 morph.
      emitVerzikDialogue(ctx.tickEvents, VERZIK_THRONE_DEPARTURE.id, VERZIK_P2_OPENING_LINE);
      break;
    case 3:
      ctx.despawnNpc(VERZIK_THRONE.id);
      break;
    case 4:
      for (const [i, tile] of PILLARS.entries()) {
        const id = pillarId(i);
        ctx.despawnNpc(id);
        ctx.spawnNpc(scenery(id, VERZIK_PILLAR_RUBBLE.npcTypeId, [...tile], 5, ctx.tick));
      }
      break;
    case 6:
      for (const [i] of PILLARS.entries()) ctx.despawnNpc(pillarId(i));
      break;
    case 13: {
      ctx.despawnNpc(VERZIK_THRONE_DEPARTURE.id);
      ctx.spawnNpc(createPhaseTwoBoss(raidScale, ctx.tick));
      break;
    }
  }
}
