import { beforeEach, describe, expect, it } from 'vitest';
import { clearResolvedArenaConfigs } from '../../../core/constants';
import type { EncounterPlayerAttackStartedInfo } from '../../../core/encounters/types';
import type { CoreGameEvent, GameEvent } from '../../../core/events/types';
import type { PartnerSetup } from '../../../core/players/partnerSetup';
import { SimulationEngine } from '../../../core/SimulationEngine';
import { OLM_HEAD_ACTOR_ID, OLM_LEFT_CLAW_ACTOR_ID, OLM_RIGHT_CLAW_ACTOR_ID } from '../../../npcs/olm/constants';
import { olmScaledHp } from '../../../npcs/olm/scaling';
import { createEmptyCombatSupplies } from '../../../types/encounterLoadout';
import { createEmptyInventory } from '../../../types/inventory';
import { createDefaultStats } from '../../../types/playerState';
import type { Coordinate } from '../../../types/simulation';
import {
  isInOlmFov,
  OLM_CLAW_SPECIAL,
  OLM_CYCLE_STEP,
  type OlmClawSpecial,
  type OlmCycleStep,
  type OlmHeadDirection,
  type OlmSide,
} from '../constants';
import { decideOlmHead } from '../headTurning';
import {
  type CapturedTeamBeat,
  OLM_TEAM_ATTACK_DUE,
  OLM_TEAM_DEAD_COUNTED,
  OLM_TEAM_HEALING_HITS,
  OLM_TEAM_MAJORITY,
  OLM_TEAM_NOBODY_IN_VIEW,
  OLM_TEAM_THRALLS,
  OLM_TEAM_TIES_BOTH_HANDS,
  OLM_TEAM_TIES_NO_HAND,
  OLM_TEAM_TIES_ONE_HAND,
  OLM_TEAM_UNEXPLAINED,
  type OlmFacing,
  type OlmTeamPhase,
  type OlmTeamPlayer,
  type OlmTeamTiles,
} from './fixtures/olmTeamHeadCapture';
import { type CapturedTeamStretch, OLM_TEAM_LOOPS, OLM_TEAM_PHASE_STARTS } from './fixtures/olmTeamRolesCapture';
import {
  type CapturedBurnContact,
  OLM_CAUGHT_BURN,
  OLM_CLAW_DAMAGE_BY_SCALE,
  OLM_TEAM_AUTOS,
  OLM_TEAM_BURN_CONTACTS,
  OLM_TEAM_BURSTS,
  OLM_TEAM_CLENCH_WINDOWS,
  OLM_TEAM_LAST_PULSE_CATCH,
  OLM_TEAM_PORTALS,
  OLM_TEAM_SIPHONS,
  OLM_TEAM_SPHERES,
} from './fixtures/olmTeamSpecialsCapture';
import {
  createOlmTestObjTypeLoader,
  OLM_HEAD_ATTACK_SEQS,
  olmState,
  RisenOlmEncounter,
  restoreArenaGlobalsAfterEach,
} from './olmTestHelpers';

restoreArenaGlobalsAfterEach();
beforeEach(() => clearResolvedArenaConfigs());

const FACING: Readonly<Record<OlmFacing, OlmHeadDirection>> = { L: 'LEFT', M: 'MIDDLE', R: 'RIGHT' };
const CLAW_HP = 600;
/** A run has at most four players. Raids of scale 8 and more, which players set by hand, have less HP than this rule. */
const LARGEST_SCALE_BY_THIS_RULE = 7;

const cite = ({ fight, phase, tick }: { fight: string; phase: string; tick: number }) => `${fight} ${phase} +${tick}`;
const playersOf = (tiles: OlmTeamTiles) => Object.keys(tiles) as OlmTeamPlayer[];
const inViewOf = (cast: Pick<CapturedTeamBeat, 'side' | 'facing' | 'tiles'>) =>
  playersOf(cast.tiles).filter((id) => {
    const tile = cast.tiles[id];
    return tile !== undefined && isInOlmFov(FACING[cast.facing], cast.side, tile);
  });

/** Everything the head does on this beat, whichever way a coin toss falls. */
function decisionsFor(beat: CapturedTeamBeat): ReadonlySet<CapturedTeamBeat['did']> {
  const handDamage = { left: 0, right: 0 };
  const mark = (hand: 'mage' | 'melee', damage: number) => {
    handDamage[hand === 'mage' ? 'left' : 'right'] += damage;
  };
  // A hit of unknown amount still marks its hand; no recorded tie between two hit hands has one.
  for (const [, hand, , dealt] of beat.hits) mark(hand, dealt === 'healed' ? 0 : (dealt ?? 1));
  for (const [hand, , dealt] of beat.thralls ?? []) mark(hand, dealt);
  const decide = (roll: number): CapturedTeamBeat['did'] => {
    const decision = decideOlmHead(
      {
        side: beat.side,
        direction: FACING[beat.facing],
        players: Object.values(beat.tiles),
        attackDue: beat.step === OLM_CYCLE_STEP.AUTO_1 || beat.step === OLM_CYCLE_STEP.AUTO_2 || beat.shifted === true,
        handDamage,
        solo: false,
      },
      () => roll,
    );
    if (decision.kind === 'attack') return 'attacks';
    if (decision.kind === 'stay') return 'stays';
    return `${beat.facing}${decision.to[0]}` as CapturedTeamBeat['did'];
  };
  return new Set([decide(0), decide(0.99)]);
}

/** The recorded beats the rule gives another answer for, each with that answer. */
const misses = (beats: readonly CapturedTeamBeat[]) =>
  beats.flatMap((beat) => {
    const decisions = decisionsFor(beat);
    return decisions.has(beat.did) ? [] : [`${cite(beat)}: ${beat.did}, not ${[...decisions].join('/')}`];
  });

const coreEvents = <T extends CoreGameEvent['type']>(events: readonly GameEvent[], type: T) =>
  events.filter((event): event is Extract<CoreGameEvent, { type: T }> => event.type === type);

/** The recorded team in the real encounter: `user` is the simulator's own player, the rest are partners. */
class RecordedTeam {
  readonly encounter: RisenOlmEncounter;
  readonly engine: SimulationEngine;
  readonly events: GameEvent[] = [];
  private readonly letters: readonly OlmTeamPlayer[];

  constructor(
    setting: { readonly side: OlmSide; readonly phase: OlmTeamPhase },
    tiles: OlmTeamTiles,
    user: OlmTeamPlayer = playersOf(tiles)[0],
    seed = 1,
    walks: Readonly<Partial<Record<OlmTeamPlayer, { readonly tick: number; readonly to: Coordinate }>>> = {},
  ) {
    this.letters = [user, ...playersOf(tiles).filter((id) => id !== user)];
    const partners = this.letters.slice(1).map((letter, index) => {
      const walk = walks[letter];
      return {
        slot: index + 1,
        roleId: 'recorded',
        label: `Player ${letter}`,
        params: {},
        options: {},
        loadout: { equipment: {}, inventory: createEmptyInventory(), supplies: createEmptyCombatSupplies() },
        stats: createDefaultStats(),
        startTile: () => tiles[letter] ?? OUTSIDE,
        createController: () => ({
          observe: () => {},
          decide: () => (walk?.tick === this.engine.currentTick + 1 ? [{ kind: 'walk', to: walk.to }] : []),
        }),
      } satisfies PartnerSetup;
    });
    this.encounter = new RisenOlmEncounter(seed);
    this.engine = new SimulationEngine({
      encounter: this.encounter,
      startPos: tiles[user] ?? OUTSIDE,
      objTypeLoader: createOlmTestObjTypeLoader(),
      mechanics: {
        infiniteHealth: true,
        olmAttacks: true,
        olmSpecials: true,
        olmSide: setting.side,
        olmStartPhase: PHASE_START[setting.phase],
      },
      combatSeed: seed,
      partners,
    });
    // Nobody dies but whom the recording says.
    for (const letter of this.letters.slice(1)) this.setHp(letter, 5000);
  }

  idOf(letter: OlmTeamPlayer): string {
    const index = this.letters.indexOf(letter);
    return index === 0 ? 'player' : `partner:${index}`;
  }

  letterOf(id: string | undefined): OlmTeamPlayer {
    return this.letters[id === 'player' ? 0 : Number(id?.split(':')[1])];
  }

  tileOf(letter: OlmTeamPlayer): Coordinate {
    return this.actorOf(letter).position;
  }

  setHp(letter: OlmTeamPlayer, hp: number): void {
    const actor = this.actorOf(letter);
    actor.vitals = { hp, maxHp: Math.max(hp, 99) };
    actor.stats = { ...actor.stats, hitpoints: { current: hp, max: Math.max(hp, 99) } };
  }

  /** Stands them where they were as the next tick started. */
  put(tiles: OlmTeamTiles): void {
    for (const letter of this.letters) {
      const actor = this.actorOf(letter);
      if (!actor.alive) continue;
      actor.position = [...(tiles[letter] ?? OUTSIDE)];
      actor.previousPosition = actor.position;
    }
  }

  step(userWalk: Coordinate = this.actorOf(this.letters[0]).position): void {
    this.engine.advanceTick([...userWalk]);
    this.events.push(...this.engine.getLastTickEvents());
  }

  /** Has the head, looking `facing`, do `step` in `ticks` ticks, all he has seen of earlier hits forgotten. */
  setBeat(facing: OlmFacing, step: OlmCycleStep, ticks: number, shifted = false): void {
    this.encounter['headDirection'] = FACING[facing];
    this.encounter['headActionTimer'] = ticks;
    this.encounter['cycleStep'] = step;
    this.encounter['shiftedAuto'] = shifted;
    this.encounter['handDamage'] = { left: 0, right: 0 };
  }

  nextSpecial(special: OlmClawSpecial): void {
    this.encounter['specialIndex'] = SPECIALS.indexOf(special);
  }

  /** An attack launched at a hand this tick, dealing `dealt` in all. */
  attack(hand: 'mage' | 'melee', dealt: number, by?: OlmTeamPlayer): void {
    const thrall = by === undefined;
    // A thrall's hit is magic, and a third of it gets through to the Melee Hand.
    const rolledDamage = thrall && hand === 'melee' ? 3 * dealt : dealt;
    const attackType = thrall || hand === 'mage' ? 'magic' : 'melee';
    const info: EncounterPlayerAttackStartedInfo = {
      tick: this.engine.currentTick,
      sourceId: this.idOf(by ?? this.letters[0]),
      targetId: hand === 'mage' ? OLM_RIGHT_CLAW_ACTOR_ID : OLM_LEFT_CLAW_ACTOR_ID,
      attackType,
      attackKind: attackType === 'magic' ? 'magic_fire' : 'melee_stab',
      accurate: thrall || dealt > 0,
      rolledDamage,
      ...(thrall && { via: 'thrall' as const }),
    };
    this.encounter.onPlayerAttackStarted(info, {} as never);
  }

  killOnNextTick(letter: OlmTeamPlayer): void {
    this.setHp(letter, 1);
    this.encounter['pendingHazardDamage'].push({
      targetId: this.idOf(letter),
      tick: this.engine.currentTick + 1,
      damage: 99,
      source: 'OlmDeepBurn',
    });
  }

  /** What the head did on the tick just played. */
  headDid(before: OlmHeadDirection): CapturedTeamBeat['did'] {
    const { head, headDirection } = olmState(this.engine);
    if (headDirection !== before) return `${before[0]}${headDirection[0]}` as CapturedTeamBeat['did'];
    const attacked = head.seqStartTick === this.engine.currentTick && OLM_HEAD_ATTACK_SEQS.has(head.seqId);
    return attacked ? 'attacks' : 'stays';
  }

  get chat(): readonly string[] {
    return coreEvents(this.events, 'game_message').map(({ segments }) => segments.map(({ text }) => text).join(''));
  }

  /** Damage of one kind so far: when, and to whom. */
  hits(source: string) {
    return this.engine
      .getDamageHistory()
      .filter((entry) => entry.source === source)
      .map(({ tick, targetId, baseDamage }) => ({ tick, to: this.letterOf(targetId), damage: baseDamage }));
  }

  private actorOf(letter: OlmTeamPlayer) {
    const actor = this.engine['worldState'].getPlayerById(this.idOf(letter));
    if (actor === null) throw new Error(`No player ${letter}`);
    return actor;
  }
}

/** Before the barrier: in the raid, not in his room. */
const OUTSIDE: Coordinate = [32, 28];
const PHASE_START = { P1: '1', P2: '2', P3: '3', head: 'head' } as const;
const SPECIALS: readonly OlmClawSpecial[] = [
  OLM_CLAW_SPECIAL.CRYSTAL_BURST,
  OLM_CLAW_SPECIAL.LIGHTNING,
  OLM_CLAW_SPECIAL.TELEPORT_PORTALS,
  OLM_CLAW_SPECIAL.LEFT_HAND_HEAL,
];

/** The recorded beat, its hits launched and its deaths died on their own ticks before it. */
function playBeat(beat: CapturedTeamBeat, seed: number): CapturedTeamBeat['did'] {
  const BEAT_TICK = 12;
  const alive = playersOf(beat.tiles).filter((id) => id !== beat.died?.[0]);
  const team = new RecordedTeam(beat, beat.tiles, alive[0], seed);
  const heals = beat.hits.some(([, , , dealt]) => dealt === 'healed');
  team.setBeat(beat.facing, beat.step, BEAT_TICK, beat.shifted);
  if (heals) {
    // The hand's own Auto-Heal, cast on the SPECIAL 8 ticks before (every one of these beats is the NULL after one).
    team.setBeat(beat.facing, OLM_CYCLE_STEP.SPECIAL, BEAT_TICK - 8);
    team.nextSpecial(OLM_CLAW_SPECIAL.LEFT_HAND_HEAL);
  }
  while (team.engine.currentTick < BEAT_TICK - 1) {
    const ago = BEAT_TICK - team.engine.currentTick;
    if (beat.died && ago - 1 === beat.died[1]) team.killOnNextTick(beat.died[0]);
    team.put(beat.tiles);
    team.step();
    if (heals && ago - 1 === 8) team.setBeat(beat.facing, beat.step, 8);
    // A hit of unknown amount still marks its hand; no recorded tie between two hit hands has one.
    for (const [by, hand, launched, dealt] of beat.hits)
      if (launched === ago - 1) team.attack(hand, dealt === 'healed' ? 20 : (dealt ?? 1), by);
    for (const [hand, launched, dealt] of beat.thralls ?? []) if (launched === ago - 1) team.attack(hand, dealt);
  }
  team.put(beat.tiles);
  team.step();
  return team.headDid(FACING[beat.facing]);
}

/** A burning player's pulse with the other beside them or near, and whether the other caught it. */
function catches(contact: CapturedBurnContact, first: 'burner' | 'other'): boolean {
  const known = CAUGHT[first].get(contact);
  if (known !== undefined) return known;
  const { phase, burner, pulse, other } = contact;
  const { team, tick } = burnContact({ phase, burner, pulse, other }, first);
  const caught = team.events.some(
    (event) =>
      event.type === 'overhead_text' && event.tick === tick && event.overheadText === OLM_CAUGHT_BURN.shout.text,
  );
  CAUGHT[first].set(contact, caught);
  return caught;
}
/** Each recorded contact played once in each order of turns, for the tests that ask about it. */
const CAUGHT = {
  burner: new Map<CapturedBurnContact, boolean>(),
  other: new Map<CapturedBurnContact, boolean>(),
};

/** A burns, and on their pulse B steps from `other.before` to `other.after`. The user's turn comes before a partner's. */
function burnContact(
  { phase, burner, pulse, other }: Pick<CapturedBurnContact, 'phase' | 'burner' | 'pulse' | 'other'>,
  first: 'burner' | 'other',
): { readonly team: RecordedTeam; readonly tick: number } {
  const land = 2;
  const tick = land + 8 * ((pulse ?? 2) - 1);
  const user = first === 'burner' ? 'A' : 'B';
  const away = { A: burner, B: OUTSIDE };
  const team = new RecordedTeam({ side: 'east', phase }, away, user, 1, { B: { tick, to: other.after } });
  team.encounter['headActionTimer'] = 999;
  team.encounter['playerState'](team.idOf('A')).deepBurnLandTick = land;
  while (team.engine.currentTick < tick - 1) {
    team.put(away);
    team.step();
  }
  team.put({ A: burner, B: other.before });
  team.step(first === 'other' ? other.after : undefined);
  expect(team.tileOf('B')).toEqual(other.after);
  return { team, tick };
}

describe('Great Olm against a team, as recorded', () => {
  describe('where the head turns', () => {
    it.each([
      { shows: 'faces most of the players, whichever hand was hit', beats: OLM_TEAM_MAJORITY },
      { shows: 'breaks a tie toward the hand that was hit, on a tied side only', beats: OLM_TEAM_TIES_ONE_HAND },
      { shows: 'breaks a tie without hits toward the middle', beats: OLM_TEAM_TIES_NO_HAND },
      { shows: 'breaks a tie between two hit hands by damage', beats: OLM_TEAM_TIES_BOTH_HANDS },
      { shows: 'attacks when one is due and anyone is in view', beats: OLM_TEAM_ATTACK_DUE },
      { shows: 'turns when nobody is in view', beats: OLM_TEAM_NOBODY_IN_VIEW },
      { shows: 'counts a dead player still on the floor', beats: OLM_TEAM_DEAD_COUNTED },
      { shows: 'ignores hits that heal the Melee Hand', beats: OLM_TEAM_HEALING_HITS },
      { shows: 'counts a thrall that dealt damage', beats: OLM_TEAM_THRALLS },
    ])('$shows', ({ beats }) => {
      expect(misses(beats)).toEqual([]);
    });

    it('tosses a coin only between two sides that see more than the middle', () => {
      const tossed = OLM_TEAM_TIES_NO_HAND.filter((beat) => decisionsFor(beat).size > 1);
      expect(tossed).toEqual(OLM_TEAM_TIES_NO_HAND.slice(-4));
      for (const beats of [OLM_TEAM_MAJORITY, OLM_TEAM_TIES_ONE_HAND, OLM_TEAM_TIES_BOTH_HANDS]) {
        for (const beat of beats) expect(decisionsFor(beat).size, cite(beat)).toBe(1);
      }
    });

    // The cases settle the rule only because the other reading fails them.
    it('would turn otherwise without the dead player, or with the hits that heal counted', () => {
      const withoutTheDead = OLM_TEAM_DEAD_COUNTED.map((beat) => {
        const tiles = { ...beat.tiles };
        if (beat.died) delete tiles[beat.died[0]];
        return { ...beat, tiles };
      });
      expect(misses(withoutTheDead)).toHaveLength(OLM_TEAM_DEAD_COUNTED.length);

      const countingHeals = OLM_TEAM_HEALING_HITS.map((beat) => ({
        ...beat,
        hits: beat.hits.map(([by, hand, ago, dealt]) => [by, hand, ago, dealt === 'healed' ? 1 : dealt] as const),
      }));
      expect(misses(countingHeals)).toHaveLength(OLM_TEAM_HEALING_HITS.length);
    });

    it('would turn otherwise without the thralls that dealt damage, or with those that did not counted', () => {
      const otherwise = OLM_TEAM_THRALLS.map((beat) => ({
        ...beat,
        thralls: beat.thralls?.map(([hand, ago, dealt]) => [hand, ago, dealt > 0 ? 0 : 1] as const),
      }));
      expect(misses(otherwise)).toHaveLength(OLM_TEAM_THRALLS.length);
    });

    // Kept so that a rule that explains them gets noticed.
    it('does not explain three recorded beats', () => {
      expect(misses(OLM_TEAM_UNEXPLAINED)).toHaveLength(OLM_TEAM_UNEXPLAINED.length);
    });
  });

  it('aims a basic attack at everyone in view and nobody else, the dead on the floor included', () => {
    for (const auto of OLM_TEAM_AUTOS) expect(inViewOf(auto), cite(auto)).toEqual(auto.at);
  });

  it('aims Prayer Spheres at players in view', () => {
    for (const cast of OLM_TEAM_SPHERES) {
      expect(inViewOf(cast), cite(cast)).toEqual(expect.arrayContaining(cast.spheres.map(([, at]) => at)));
    }
  });

  it('has only the runner who sets the head in his view on the attack after he turns LEFT', () => {
    for (const { fight, side, players, setter, ticks } of OLM_TEAM_LOOPS) {
      // He attacks LEFT on ticks 8 and 24, and sees them where the tick before ended.
      for (const attack of [8, 24]) {
        const tiles = ticks.find(([tick]) => tick === attack - 1)?.[1] ?? [];
        const seen = players.filter((_, index) => {
          const tile = tiles[index];
          return tile != null && isInOlmFov('LEFT', side, tile);
        });
        expect(seen, `${fight} +${attack}`).toEqual([setter]);
      }
    }
  });

  it('gives a claw the HP the recorded ones took to kill, by raid scale and not by players', () => {
    for (const { fight, scale, mageHand } of OLM_CLAW_DAMAGE_BY_SCALE) {
      if (scale > LARGEST_SCALE_BY_THIS_RULE) continue;
      // They regenerate 1 HP every 100 ticks on the way.
      const regenerated = mageHand - olmScaledHp(CLAW_HP, scale);
      expect(regenerated, fight).toBeGreaterThanOrEqual(0);
      expect(regenerated, fight).toBeLessThanOrEqual(5);
    }
  });

  it('clenches at a twentieth of that HP, whoever dealt the damage', () => {
    for (const { fight, scale, damage, clenched } of OLM_TEAM_CLENCH_WINDOWS) {
      if (scale > LARGEST_SCALE_BY_THIS_RULE) continue;
      const total = damage.reduce((sum, [, dealt]) => sum + dealt, 0);
      expect(total >= olmScaledHp(CLAW_HP, scale) / 20, `${fight}: ${total} at scale ${scale}`).toBe(clenched);
    }
  });

  describe('through the encounter', () => {
    it.each([
      { shows: 'most of the players', beats: OLM_TEAM_MAJORITY },
      { shows: 'a tie with one hand hit', beats: OLM_TEAM_TIES_ONE_HAND },
      { shows: 'a tie with both hands hit', beats: OLM_TEAM_TIES_BOTH_HANDS },
      { shows: 'an attack due', beats: OLM_TEAM_ATTACK_DUE },
      { shows: 'nobody in view', beats: OLM_TEAM_NOBODY_IN_VIEW },
      { shows: 'a dead player on the floor', beats: OLM_TEAM_DEAD_COUNTED },
      { shows: 'hits that heal the Melee Hand', beats: OLM_TEAM_HEALING_HITS },
      { shows: 'thralls', beats: OLM_TEAM_THRALLS },
    ])('turns the same on $shows', ({ beats }) => {
      expect(beats.map((beat) => `${cite(beat)}: ${playBeat(beat, 1)}`)).toEqual(
        beats.map((beat) => `${cite(beat)}: ${beat.did}`),
      );
    });

    it('turns the same on a tie with no hand hit, some of them either way', () => {
      for (const beat of OLM_TEAM_TIES_NO_HAND) {
        const decisions = decisionsFor(beat);
        const did = new Set<CapturedTeamBeat['did']>();
        for (let seed = 1; seed <= 8 && (seed <= 2 || did.size < decisions.size); seed++) did.add(playBeat(beat, seed));
        expect(did, cite(beat)).toEqual(decisions);
        expect(did, cite(beat)).toContain(beat.did);
      }
    });

    /** Plays a stretch from the end of tick `from`; the beats that went another way than recorded. */
    const replay = (stretch: CapturedTeamStretch, from: number, start: (team: RecordedTeam) => void): string[] => {
      const tilesAt = (row: CapturedTeamStretch['ticks'][number]): OlmTeamTiles =>
        Object.fromEntries(stretch.players.map((id, index) => [id, row[1][index] ?? OUTSIDE]));
      const rows = stretch.ticks.filter(([tick]) => tick >= from);
      const team = new RecordedTeam(stretch, tilesAt(rows[0]));
      const launch = ([, , , attacks]: CapturedTeamStretch['ticks'][number]) => {
        for (const [by, target, dealt] of attacks ?? [])
          if (target !== 'head') team.attack(target, typeof dealt === 'number' ? dealt : 1, by);
      };
      start(team);
      launch(rows[0]);
      const wrong: string[] = [];
      for (const [index, row] of rows.slice(1).entries()) {
        const before = olmState(team.engine).headDirection;
        team.put(tilesAt(rows[index]));
        team.step();
        const did = team.headDid(before);
        const recorded = row[2] === null ? 'stays' : row[2].length === 1 ? 'attacks' : row[2];
        if (did !== recorded) wrong.push(`${stretch.fight} ${stretch.phase} ${row[0]}: ${recorded}, not ${did}`);
        launch(row);
      }
      return wrong;
    };

    it.each(OLM_TEAM_LOOPS)('turns with $fight through two loops: $shows', (stretch) => {
      // From the SPECIAL's end, 4 ticks before the AUTO_1 of tick 0. He attacks RIGHT on it.
      const wrong = replay(stretch, -4, (team) => team.setBeat('R', OLM_CYCLE_STEP.AUTO_1, 4));
      expect(wrong).toEqual([]);
    });

    it.each(OLM_TEAM_PHASE_STARTS)('opens a phase with $fight: $shows', (stretch) => {
      // A run that starts risen is 6 ticks into a later phase.
      const wrong = replay(stretch, stretch.phase === 'P1' ? 0 : 6, () => {});
      expect(wrong).toEqual([]);
    });

    /** The team with the hand's next special due on tick 1. */
    const castingAt = (
      cast: Pick<CapturedTeamBeat, 'side' | 'phase' | 'facing' | 'tiles'>,
      special: OlmClawSpecial,
      user?: OlmTeamPlayer,
      seed?: number,
    ) => {
      const team = new RecordedTeam(cast, cast.tiles, user, seed);
      team.setBeat(cast.facing, OLM_CYCLE_STEP.SPECIAL, 1);
      team.nextSpecial(special);
      return team;
    };

    it('puts a burst crystal under everyone off a pool, one to a shared tile', () => {
      for (const cast of OLM_TEAM_BURSTS) {
        const team = castingAt(cast, OLM_CLAW_SPECIAL.CRYSTAL_BURST);
        const unexplained: Coordinate[] = [];
        for (const id of playersOf(cast.tiles)) {
          const tile = cast.tiles[id];
          if (tile === undefined) continue;
          if (cast.without?.[id] === 'pool')
            team.encounter['acidPools'].push({ x: tile[0], y: tile[1], expireTick: 9 });
          if (cast.without?.[id] === 'unexplained') unexplained.push([...tile]);
        }
        team.step();
        const crystals = olmState(team.engine).crystalBursts.map(({ x, y }) => `${x},${y}`);
        expect(crystals.sort(), cite(cast)).toEqual([...cast.crystals, ...unexplained].map(String).sort());
      }
    });

    it('pairs the players the recordings do, and tells those paired', () => {
      const pairsOf = (pairs: readonly (readonly string[])[]) => pairs.map((pair) => [...pair].sort().join('')).sort();
      for (const cast of OLM_TEAM_PORTALS) {
        for (const recorder of Object.keys(cast.told) as OlmTeamPlayer[]) {
          const wanted = pairsOf(cast.pairs);
          let drawn: { pairs: string[]; told: boolean } | undefined;
          for (let seed = 1; seed <= 40 && drawn?.pairs.join() !== wanted.join(); seed++) {
            const team = castingAt(cast, OLM_CLAW_SPECIAL.TELEPORT_PORTALS, recorder, seed);
            team.step();
            const pairs = (olmState(team.engine).portalPairs ?? []).map(({ playerIds }) =>
              playerIds.map((id) => team.letterOf(id)),
            );
            drawn = {
              pairs: pairsOf(pairs),
              told: team.chat.some((line) => line.startsWith('You have been paired')),
            };
          }
          expect(drawn, `${cite(cast)}, told ${recorder}`).toEqual({
            pairs: wanted,
            told: cast.told[recorder],
          });
        }
      }
    });

    it('swaps a pair and hurts both by the distance a tick later', () => {
      for (const cast of OLM_TEAM_PORTALS) {
        if (!cast.swap) continue;
        const { pair, from, damage } = cast.swap;
        const team = new RecordedTeam(cast, { [pair[0]]: from[0], [pair[1]]: from[1] });
        team.setBeat('M', OLM_CYCLE_STEP.SPECIAL, 1);
        team.nextSpecial(OLM_CLAW_SPECIAL.TELEPORT_PORTALS);
        team.step();
        team.encounter['headActionTimer'] = 99;
        const standing = { [pair[0]]: from[0], [pair[1]]: from[1] };
        while (team.engine.currentTick < 11) {
          team.put(standing);
          team.step();
        }
        // The later of the recordings' two timings, whichever this cast had (great-olm-policy.md).
        expect(
          pair.map((id) => team.tileOf(id)),
          cite(cast),
        ).toEqual([from[1], from[0]]);
        team.step();
        expect(
          team.hits('OlmPortal').sort((a, b) => a.to.localeCompare(b.to)),
          cite(cast),
        ).toEqual(pair.map((to, index) => ({ tick: 12, to, damage: damage[index] })));
      }
    });

    it('saps everyone off the pools and heals the head five times the total, or all it is missing', () => {
      for (const cast of OLM_TEAM_SIPHONS) {
        const team = new RecordedTeam(cast, cast.standing);
        team.encounter['headActionTimer'] = 99;
        const [first, second] = cast.pools.map(([x, y]) => ({ x, y, visibleFromTick: 0 }));
        team.encounter['lifeSiphons'].push({ id: 'siphon', pools: [first, second], resolveTick: 2 });
        // Hitpoints that lose what was recorded: a fifth and one more. Whoever was on a pool has plenty to lose.
        for (const id of playersOf(cast.standing)) team.setHp(id, 5 * ((cast.damage[id] ?? 20) - 1) + 2);
        const head = team.engine['worldState'].getNpc(OLM_HEAD_ACTOR_ID);
        if (!head) throw new Error('Expected the head');
        const before = head.vitals.maxHp - (cast.missing ?? 700);
        head.vitals.hp = before;
        team.step();
        team.step();
        const sapped = team.hits('OlmLifeSiphon');
        expect(Object.fromEntries(sapped.map(({ to, damage }) => [to, damage])), cite(cast)).toEqual(cast.damage);
        expect(head.vitals.hp - before, cite(cast)).toBe(cast.healed);
      }
    });

    it('passes a Deep Burn on as recorded, in one order of turns or the other', () => {
      for (const contact of OLM_TEAM_BURN_CONTACTS) {
        const either = new Set([catches(contact, 'burner'), catches(contact, 'other')]);
        expect(either.has(contact.caught), cite(contact)).toBe(contact.odd !== true);
      }
    });

    // Recorded both ways: three contacts are the tile before the other's step, and four the one after it.
    it('passes it to where the other stands on the burner’s turn, after their own step only if they go first', () => {
      const near = (a: Coordinate, b: Coordinate) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;
      for (const contact of OLM_TEAM_BURN_CONTACTS) {
        const { burner, other } = contact;
        expect(catches(contact, 'burner'), `${cite(contact)}, burner first`).toBe(near(burner, other.before));
        expect(catches(contact, 'other'), `${cite(contact)}, other first`).toBe(near(burner, other.after));
      }
    });

    // The user's turn, A's, comes before a partner's.
    it('lets a burner whose burn has just ended catch another’s on the same tick', () => {
      const { phase, ending, other } = OLM_TEAM_LAST_PULSE_CATCH;
      const apart = { A: [...ending] as Coordinate, B: [30, 50] as Coordinate };
      const team = new RecordedTeam({ side: 'east', phase }, apart, 'A');
      team.encounter['headActionTimer'] = 999;
      // A's sixth pulse is on B's fifth.
      team.encounter['playerState'](team.idOf('A')).deepBurnLandTick = 2;
      team.encounter['playerState'](team.idOf('B')).deepBurnLandTick = 10;
      while (team.engine.currentTick < 41) {
        team.put(apart);
        team.step();
      }
      team.put({ A: [...ending], B: [...other] });
      team.step();
      expect(team.chat).toContain('You feel the deep burning inside dissipate.');
      expect(team.chat).toContain(OLM_CAUGHT_BURN.shout.text);
    });

    it('burns whoever caught it five times, whichever pulse passed it on', () => {
      for (const pulse of [1, 6]) {
        const at: Coordinate = [30, 40];
        const { team, tick } = burnContact(
          { phase: 'P1', burner: at, pulse, other: { before: at, after: at } },
          'other',
        );
        // Apart from here, or they would pass it back and forth.
        team.put({ A: [36, 50], B: at });
        while (team.engine.currentTick < tick + 60) team.step();
        const { pulses, damage, dissipates, shout } = OLM_CAUGHT_BURN;
        const since = (ticks: readonly (number | undefined)[]) => ticks.map((at) => (at ?? 0) - tick);
        const shouted = coreEvents(team.events, 'overhead_text').flatMap(({ anchor, tick: at, overheadText }) =>
          anchor.kind === 'actor' && anchor.actorId === team.idOf('B') ? [[at, overheadText] as const] : [],
        );
        expect(shouted[0]).toEqual([tick + shout.at, shout.text]);
        expect(since(shouted.slice(1).map(([at]) => at))).toEqual(pulses);
        const burned = team.hits('OlmDeepBurn').filter(({ to }) => to === 'B');
        expect(since(burned.map(({ tick: at }) => at))).toEqual(damage.at);
        expect(burned.every(({ damage: dealt }) => dealt === damage.each)).toBe(true);
        const ended = coreEvents(team.events, 'game_message').filter(({ segments }) =>
          segments[0].text.endsWith('inside dissipate.'),
        );
        expect(since(ended.map(({ tick: at }) => at))).toEqual([dissipates]);
      }
    });
  });
});
