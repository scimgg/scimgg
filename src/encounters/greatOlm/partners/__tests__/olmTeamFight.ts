import { expect } from 'vitest';
import { isGreatOlmSnapshot } from '../../../../core/encounters/snapshot';
import { observeTick, type PartnerTick } from '../../../../core/partners/observation';
import { type PartnerControllerInstance, partnerRole } from '../../../../core/partners/partner';
import type { Tile } from '../../../../core/partners/view';
import type { PlayerInput } from '../../../../core/playerInput';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID } from '../../../../npcs/olm/constants';
import type { MechanicsConfig } from '../../../../types/simulation';
import { createPartnerEngine, type FightRole, playPartyFight } from '../../../partnerFight';
import { requestedPartners } from '../../../partnerRoster';
import { createOlmTestObjTypeLoader } from '../../__tests__/olmTestHelpers';
import {
  isInOlmFov,
  lateralOffset,
  OLM_BARRIER_KEY,
  OLM_ENTRANCE_Y,
  type OlmHeadDirection,
  type OlmSide,
} from '../../constants';
import type { GreatOlmPublicState } from '../../snapshot';
import { olmCertification } from '../certification';
import { olmHeadRunner } from '../headRunner';
import { olmMeleeHand } from '../meleeHand';
import { createOlmObserver, type OlmPartnerView, olmFacts } from '../view';

/** Whole fights for the tests of Olm's roles: who sits in the user's place, and what the head did. */

const act = (action: Extract<PlayerInput, { kind: 'action' }>['action']): PlayerInput => ({ kind: 'action', action });
export const runner = (setsHead = true): FightRole => ({ roleId: olmHeadRunner.id, options: { setsHead } });

export const olmOf = ({ state }: PartnerTick): GreatOlmPublicState => {
  if (!isGreatOlmSnapshot(state.encounter)) throw new Error('not a Great Olm fight');
  return state.encounter.state;
};

/** Someone at the user's keyboard: `play` says what to click after each tick, once through the barrier. */
export function user(play: (tick: PartnerTick) => readonly PlayerInput[], enters = true): PartnerControllerInstance {
  let last: PartnerTick | null = null;
  return {
    observe: (tick) => {
      last = tick;
    },
    decide: () => {
      if (last === null) return [];
      if (last.self.actor.position[1] >= OLM_ENTRANCE_Y) return play(last);
      return enters && last.self.walkTarget === null ? [act({ type: 'locInteraction', key: OLM_BARRIER_KEY })] : [];
    },
  };
}
export const idle = () => user(() => []);

/** Stands on the Melee Hand's side out of the middle's view, as thumb players do, and fights that hand. */
export const thumbPlayer = () =>
  user((tick) => {
    const { side, risingTicks, phase, leftClaw } = olmOf(tick);
    const [x, y] = tick.self.actor.position;
    const [toX, toY] = side === 'east' ? [37, 38] : [28, 50];
    if (risingTicks > 0) return [];
    if (x !== toX || y !== toY) return tick.self.walkTarget === null ? [{ kind: 'walk', to: [toX, toY] }] : [];
    const lance = tick.self.actor.inventory.findIndex((item) => item?.id === 22978);
    const wields: readonly PlayerInput[] =
      lance === -1 ? [] : [act({ type: 'equipFromInventory', inventoryIndex: lance, itemId: 22978, slot: 'weapon' })];
    const targetId = phase === 'head' ? OLM_HEAD_ACTOR_ID : OLM_LEFT_CLAW_ACTOR_ID;
    const there = tick.state.npcs.some(({ id, alive }) => id === targetId && alive) && leftClaw.state !== 'clenched';
    if (!there || (tick.state.attackTarget === targetId && lance === -1)) return wields;
    return [...wields, act({ type: 'attackTarget', targetId })];
  });

/** One action of the head: how it looked before and after, and where everyone was as it looked. */
export interface Beat {
  readonly tick: number;
  readonly step: number;
  readonly from: OlmHeadDirection;
  readonly to: OlmHeadDirection;
  readonly side: OlmSide;
  /** Rows from the centre, the Melee Hand's side positive: the user, then the partners. */
  readonly rows: readonly number[];
  readonly seen: readonly boolean[];
  readonly cast: boolean;
  /** Both hands were up, and the Melee Hand free to cast. */
  readonly open: boolean;
}

interface FightOptions {
  readonly seed?: number;
  readonly team: readonly FightRole[];
  readonly user?: PartnerControllerInstance;
  readonly userRole?: FightRole;
  readonly mechanics?: Readonly<Partial<MechanicsConfig>>;
  readonly maxTicks?: number;
}

export function fight({ seed = 1, team, user: played, userRole, mechanics = {}, maxTicks = 1500 }: FightOptions) {
  const beats: Beat[] = [];
  /** The ticks lightning first showed on. */
  const struck: number[] = [];
  const role = userRole ?? runner();
  const own = played ?? partnerRole(olmCertification.support, role.roleId).create({}, role.options);
  let before: { readonly olm: GreatOlmPublicState; readonly tiles: readonly Tile[] } | null = null;
  const character: PartnerControllerInstance = {
    observe: (tick) => {
      const olm = olmOf(tick);
      if (before !== null && olm.head.state === 'active' && before.olm.cycleStep !== olm.cycleStep) {
        const { side, headDirection: from, cycleStep: step, leftClaw, rightClaw } = before.olm;
        beats.push({
          ...{ tick: tick.state.currentTick, step, from, to: olm.headDirection, side },
          rows: before.tiles.map(([, y]) => lateralOffset(side, y)),
          seen: before.tiles.map(([x, y]) => isInOlmFov(from, side, [x, y])),
          cast: tick.events.some(({ type }) => type === 'olm_claw_special'),
          open: leftClaw.state === 'active' && rightClaw.state === 'active',
        });
      }
      if (olm.lightningBolts.length > 0 && !before?.olm.lightningBolts.length) struck.push(tick.state.currentTick);
      const { playerPosition, partners = [] } = tick.state;
      before = { olm, tiles: [playerPosition, ...partners.map(({ position }) => position)] };
      own.observe(tick);
    },
    decide: () => own.decide(),
  };
  const scores = playPartyFight({
    ...{ certification: olmCertification, seed, itemStats: createOlmTestObjTypeLoader(), maxTicks },
    mechanics: { infiniteHealth: true, infiniteStamina: true, olmSide: 'east', ...mechanics },
    user: { ...role, character },
    partners: team,
  });
  // A bolt on the row beside it as it first shows is there before any click could move it.
  const avoidable = scores.partners.map(({ incidents }) =>
    incidents.filter(
      ({ kind, source = '', tick }) =>
        kind === 'hazard hit' &&
        !NOT_AVOIDABLE.has(source) &&
        !(source === 'OlmLightning' && struck.includes(tick - 1)),
    ),
  );
  return { ...scores, beats, avoidable };
}

/** What a partner beside a user is hit by only when nothing it could do would have spared it; the rest is `avoidable`. */
const NOT_AVOIDABLE = new Set(['GreatOlm', 'OlmDeepBurn', 'Poison', 'OlmPortal', 'OlmAcidPool', 'OlmLifeSiphon']);

/** Everything `role` was shown in the user's place beside another, and what it did. */
export function watch(
  { id, create }: typeof olmHeadRunner | typeof olmMeleeHand,
  mechanics: Readonly<Partial<MechanicsConfig>>,
  maxTicks: number,
  /** Changes each tick before the observer sees it. */
  shown: (tick: PartnerTick) => PartnerTick = (tick) => tick,
) {
  const views: OlmPartnerView[] = [];
  const inputs: (readonly PlayerInput[])[] = [];
  const observe = createOlmObserver();
  const [role, copy] = [create(), create()];
  const character: PartnerControllerInstance = {
    observe: (source) => {
      const tick = shown(source);
      views.push(observe(observeTick(tick, views.at(-1) ?? null, olmFacts(tick))));
    },
    decide: () => {
      const view = views[views.length - 1];
      const decided = role.decide(view);
      inputs.push(decided);
      // A view that went through JSON holds no engine, function or class: only data.
      expect(copy.decide(JSON.parse(JSON.stringify(view)) as OlmPartnerView)).toEqual(decided);
      return decided;
    },
  };
  fight({ team: [runner(false)], userRole: { roleId: id }, user: character, mechanics, maxTicks });
  return { views, inputs };
}

/** A team beside a user who stands still, a tick at a time, with everything each was shown and chose. */
export function staged(team: readonly FightRole[], mechanics: Readonly<Partial<MechanicsConfig>>, seed = 1) {
  const minds = team.map(({ roleId, options }) => {
    const role = [olmHeadRunner, olmMeleeHand].find(({ id }) => id === roleId);
    if (role === undefined) throw new Error(`no '${roleId}'`);
    const views: OlmPartnerView[] = [];
    const inputs: (readonly PlayerInput[])[] = [];
    const [observe, controller] = [createOlmObserver(), role.create({}, options)];
    const character: PartnerControllerInstance = {
      observe: (tick) => void views.push(observe(observeTick(tick, views.at(-1) ?? null, olmFacts(tick)))),
      decide: () => {
        inputs.push(controller.decide(views[views.length - 1]));
        return inputs[inputs.length - 1];
      },
    };
    return { views, inputs, character };
  });
  const settings = { infiniteHealth: true, infiniteStamina: true, olmSide: 'east', ...mechanics } as const;
  const engine = createPartnerEngine({
    certification: olmCertification,
    roleId: olmHeadRunner.id,
    seed,
    itemStats: createOlmTestObjTypeLoader(),
    mechanics: settings,
    partners: requestedPartners(
      olmCertification.support.kind,
      team.map((role, index) => ({ slot: index + 1, ...role })),
    ).map((setup, index) => ({ ...setup, createController: () => minds[index].character })),
  });
  return {
    engine,
    minds,
    advance: (ticks = 1) => {
      for (let n = 0; n < ticks; n++) engine.advanceTick(engine.playerPosition);
    },
    /** Changes the practice settings on top of the ones it started with. */
    set: (changes: Readonly<Partial<MechanicsConfig>>) => engine.setMechanicsConfig({ ...settings, ...changes }),
  };
}

/** Whether each action of the head from view `from` on came on the tick the view before had said it would. */
export function expectActionsForetold(views: readonly OlmPartnerView[], from = 0): number {
  let actions = 0;
  for (const [index, view] of views.slice(0, -1).entries()) {
    const { head } = views[index + 1];
    if (index < from || view.head === null || head === null) continue;
    const acted = head.step !== view.head.step;
    expect(acted, `on ${view.tick + 1}`).toBe(view.head.actsOn === view.tick + 1);
    if (acted) actions += 1;
  }
  return actions;
}

/** Shows each tick with everything nobody could see made up, and counts those the wall hid him on. */
export function misleading() {
  let hidden = 0;
  const mislead = (source: PartnerTick): PartnerTick => {
    const { state } = source;
    const olm = olmOf(source);
    const hit = new Set(
      state.damageHistory.filter(({ tick }) => tick === state.currentTick).map(({ targetId }) => targetId),
    );
    const underTheWall = olm.risingTicks > 4 || olm.head.state !== 'active';
    if (underTheWall) hidden += 1;
    const made = { ...olm, side: 'west', headDirection: 'RIGHT', cycleStep: 3 };
    return {
      ...source,
      state: {
        ...state,
        npcs: state.npcs.map((npc) => (hit.has(npc.id) || npc.hp === 0 ? npc : { ...npc, hp: 1 })),
        partners: state.partners?.map((partner) => ({ ...partner, attackTarget: 'nobody', activePrayer: null })),
        encounter: { ...state.encounter, state: underTheWall ? made : olm } as typeof state.encounter,
      },
    };
  };
  return { mislead, hidden: () => hidden };
}
