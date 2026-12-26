import type { ActorId } from '../core/actors/types';
import { ENGINE_RUN_BOOTSTRAP_VERSION } from '../core/engineRunConfig';
import { type PartnerCertification, PartnerJudge, type PartnerScore, type PlayedRole } from '../core/partners/judge';
import { type ParamOverrides, type PartnerControllerInstance, partnerRole } from '../core/partners/partner';
import { characterTick, runPartner } from '../core/partners/run';
import { type PartnerSetup, recordPartner } from '../core/players/partnerSetup';
import { partnerActorId } from '../core/players/playerIds';
import { fmix32 } from '../core/rng';
import { SimulationEngine } from '../core/SimulationEngine';
import type { ObjTypeLoader } from '../rs/config/objtype/ObjTypeLoader';
import { cloneCombatSupplies } from '../types/encounterLoadout';
import { createDefaultStats } from '../types/playerState';
import type { MechanicsConfig } from '../types/simulation';
import { encounterPartnerVersion, encounterReplayVersion } from './catalog';
import { requestedPartners } from './partnerRoster';
import { encounterRegistry } from './registry';

/** The longest a scored fight is played before it counts as unfinished. */
const MAX_FIGHT_TICKS = 2000;

/** A role as one character of a scored fight plays it, on the role's own loadout. */
export interface FightRole extends PlayedRole {
  readonly params?: ParamOverrides;
}

export interface PartnerFight {
  readonly certification: PartnerCertification;
  /** Numbers the fight: everything the fight rolls comes from it. A uint32, as every encounter seed is. */
  readonly seed: number;
  /** The game's item stats; without them every equipment bonus is zero. */
  readonly itemStats: ObjTypeLoader | null;
  /** Changes to the encounter's own default mechanics. */
  readonly mechanics?: Readonly<Partial<MechanicsConfig>>;
  readonly maxTicks?: number;
}

/**
 * A fresh engine on fight number `seed`, the user's character in `roleId`'s loadout and `partners` beside
 * it. Set up through the run configuration a recording is rebuilt from, so every roll is pinned.
 */
export function createPartnerEngine(
  fight: PartnerFight & { readonly roleId: string; readonly partners?: readonly PartnerSetup[] },
): SimulationEngine {
  const { certification, seed, partners = [] } = fight;
  // Given a seed it cannot use, an encounter rolls its own, and the fight would never be the same twice.
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    throw new RangeError(`a fight's seed must be a whole number from 0 to ${0xffffffff}, got ${seed}`);
  }
  const { kind } = certification.support;
  const { loadout } = partnerRole(certification.support, fight.roleId);
  const encounterVersion = encounterReplayVersion(kind);
  if (encounterVersion === null) throw new Error(`'${kind}' is not an encounter`);
  const partnerVersion = encounterPartnerVersion(kind);
  const encounter = encounterRegistry.create(kind);
  const mechanicsConfig = { ...encounter.getDefaultMechanicsConfig(), ...fight.mechanics };
  const { seeds, start } = certification.fight(seed, mechanicsConfig);
  const engine = new SimulationEngine({
    encounter,
    objTypeLoader: fight.itemStats ?? undefined,
    enableIntro: false,
    partners,
  });
  engine.reset(undefined, {
    completionOwnership: 'encounter-owned',
    encounter: { kind, seeds: { ...seeds } },
    bootstrap: {
      version: ENGINE_RUN_BOOTSTRAP_VERSION,
      encounterVersion,
      startPosition: [start[0], start[1]],
      baseStats: createDefaultStats(),
      enableIntro: false,
      mechanicsConfig,
      inventory: loadout.inventory.map((slot) => (slot === null ? null : { ...slot })),
      equipment: { ...loadout.equipment },
      combatSupplies: cloneCombatSupplies(loadout.supplies),
      attackStylePerCategory: {},
      prepotApplied: false,
      combatSeed: fmix32(seed),
      ...(partners.length === 0
        ? {}
        : {
            partners: partners.map((partner) => recordPartner(partner, mechanicsConfig)),
            ...(partnerVersion === null ? {} : { partnerVersion }),
          }),
    },
  });
  // A reset opens with nothing equipped, and equipping resolves the attack style.
  engine.setInventory(loadout.inventory.map((slot) => (slot === null ? null : { ...slot })));
  engine.setEquipment({ ...loadout.equipment });
  engine.setCombatSupplies(cloneCombatSupplies(loadout.supplies));
  return engine;
}

/** Plays one whole solo fight without a screen and scores it. The same fight and role give the same score. */
export function playPartnerFight(fight: PartnerFight & FightRole): PartnerScore {
  return playPartyFight({ ...fight, user: fight, partners: [] }).user;
}

/**
 * Plays one whole fight with real partners in it and scores everyone. `user` says who is in the user's
 * place: a role, and what plays its character instead of the role itself, if anything does.
 */
export function playPartyFight(
  fight: PartnerFight & {
    readonly user: FightRole & { readonly character?: PartnerControllerInstance };
    /** In slot order. */
    readonly partners: readonly FightRole[];
  },
): { readonly user: PartnerScore; readonly partners: readonly PartnerScore[] } {
  const { certification, user, maxTicks = MAX_FIGHT_TICKS } = fight;
  // The engine makes its partners as the first tick is played.
  if (maxTicks < 1) throw new RangeError(`a fight is played for at least one tick, got ${maxTicks}`);
  const judges = new Map<ActorId, PartnerJudge>();
  const partners = requestedPartners(
    certification.support.kind,
    fight.partners.map((role, index) => ({ slot: index + 1, ...role })),
  ).map(
    (setup): PartnerSetup => ({
      ...setup,
      createController: () => {
        const judge = new PartnerJudge(setup.createController(), certification, setup);
        judges.set(partnerActorId(setup.slot), judge);
        return judge;
      },
    }),
  );
  const engine = createPartnerEngine({ ...fight, roleId: user.roleId, partners });
  const score = runPartner({
    engine,
    character: user.character ?? partnerRole(certification.support, user.roleId).create(user.params, user.options),
    certification,
    role: user,
    maxTicks,
    // The engine shows a dead partner nothing, so of its last tick its judge is told here.
    onPlayed: ({ state }) => {
      for (const { id, diedTick } of state.partners ?? []) {
        if (diedTick === state.currentTick) judges.get(id)?.observeDeath(characterTick(engine, id, null));
      }
    },
  });
  const state = engine.getState();
  return { user: score, partners: partners.map(({ slot }) => judges.get(partnerActorId(slot))!.score(state)) };
}
