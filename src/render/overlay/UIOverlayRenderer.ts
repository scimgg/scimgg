import { canShowNpcHealthBar } from '../../core/actors/NpcActor';
import type { ActorId } from '../../core/actors/types';
import {
  type GameEvent,
  type HitsplatType,
  isCoreEvent,
  type OverheadTextAnchor,
  type OverheadTextSegment,
} from '../../core/events/types';
import { PLAYER_ACTOR_ID } from '../../core/players/playerIds';
import type { EncounterPluginKey } from '../../data/encounterPlugins';
import type { NpcSnapshot, PartnerState, SimulationState } from '../../types/simulation';
import { PrayerType } from '../../types/simulation';
import { type TzhaarHpTrackerOptions, tzhaarHpLocationFor, tzhaarHpTextColor } from '../../types/tzhaarHpTracker';
import {
  resolveTickColor,
  type TickColorOverrides,
  type TickCounterNumber,
  tickCounterNumber,
} from '../../util/tickColor';
import { CLIENT_CYCLES_PER_TICK } from '../core/animation';
import type { Projection2D } from '../core/camera';
import type { HitsplatOverlay, RenderQueue, ScreenPoint } from '../core/commands';
import type { Vec2 } from '../core/types';
import type { NpcOverlayHeights } from '../npc/NpcInstanceManager';
import { interpolateNpcPosition, npcCrawlProgress } from '../npc/npcRenderPosition';
import { isNpcStandingAt } from '../npc/npcStanding';
import { getTerrainHeightInterpolated } from '../shared/renderUtils';
import {
  CHARGE_HEAD_BAR_WIDTH,
  DEFAULT_HEAD_BAR_TYPE,
  HEAD_BAR_DURATION_TICKS,
  type HeadBarSprites,
  type HeadBarType,
  headBarSprites,
} from './headBar';
import { npcDespawnTimerRatio } from './npcDespawnTimer';

/** The player's overhead for each active prayer that has one; the preloader warms every entry. */
export const PRAYER_OVERHEAD_ICON_PATHS: Readonly<Partial<Record<string, string>>> = {
  [PrayerType.ProtectMagic]: '/assets/ui/overhead_magic.png',
  [PrayerType.ProtectRange]: '/assets/ui/overhead_missiles.png',
  [PrayerType.ProtectMelee]: '/assets/ui/overhead_melee.png',
  // Redemption carries an overhead in OSRS (RuneLite HeadIcon.REDEMPTION). The sprite is frame 5
  // of the HEADICONS_PRAYER sheet (cache sprite 440), the same sheet frames 0-2 of which are the
  // three protection icons above.
  [PrayerType.Redemption]: '/assets/ui/overhead_redemption.png',
};

/**
 * NPC overhead prayer icons by their frame of the head icon sheet (cache sprite 440): the three protection
 * icons and the three two-prayer icons NPCs such as the Doom of Mokhaiotl's larvae wear.
 */
export const NPC_HEAD_ICON_PATHS: Readonly<Record<number, string>> = {
  0: '/assets/ui/overhead_melee.png',
  1: '/assets/ui/overhead_missiles.png',
  2: '/assets/ui/overhead_magic.png',
  6: '/assets/ui/overhead_magic_missiles.png',
  7: '/assets/ui/overhead_melee_missiles.png',
  8: '/assets/ui/overhead_melee_magic.png',
};

type HitsplatOverlayType = HitsplatOverlay['type'];

interface HitsplatEntry {
  amount: number;
  type: HitsplatOverlayType;
  spawnTick: number;
  expiryTick: number;
}

const OVERLAY_TYPE_BY_HITSPLAT_TYPE: Readonly<Record<HitsplatType, HitsplatOverlayType>> = {
  damage: 'damage',
  block: 'block',
  poison: 'poison',
  venom: 'venom',
  doom: 'doom',
  heal: 'heal',
  burn: 'burn',
  bleed: 'bleed',
  sanity_drain: 'sanity_drain',
  sanity_restore: 'sanity_restore',
};

/**
 * Another source's look for the types that have one (`hitsplat_spawned.otherSource`): damage (16) and
 * block (12) become 17 and 13. Every other type is one of osrs-docs' "always active" hitsplats, the
 * same whoever dealt it ("Hit mask", Hit Types, MIT).
 */
const OTHER_SOURCE_OVERLAY_TYPE: Readonly<Partial<Record<HitsplatType, HitsplatOverlayType>>> = {
  damage: 'damage-other',
  block: 'block-other',
};

/**
 * How long each splat shows, in client cycles: its hitsplat definition's display cycles (cache 2772,
 * config index 2 group 32, decoded with RuneLite's HitSplatLoader, BSD-2-Clause). Damage (16, shown
 * as 28), another's damage (17, as 29), block (12, as 26), another's block (13, as 27), max hit (43,
 * as 48), poison (65, as 68), venom (5), heal (6), bleed (67), sanity drained (71) and restored (72) and doom (73) each give 50; burn (74) 30. None sets a fade (opcodes 11 and 14) or a scroll
 * (opcodes 7 and 10), so a splat stands still at full opacity and then goes.
 */
const HITSPLAT_DISPLAY_CYCLES: Readonly<Record<HitsplatOverlayType, number>> = {
  damage: 50,
  'damage-other': 50,
  block: 50,
  'block-other': 50,
  max: 50,
  poison: 50,
  venom: 50,
  heal: 50,
  bleed: 50,
  doom: 50,
  burn: 30,
  sanity_drain: 50,
  sanity_restore: 50,
};

interface ActorHitsplatState {
  slots: (HitsplatEntry | null)[];
  roundRobin: number;
  healthBarVisibleUntilTick: number;
  /** The spawn tick of the latest hitsplat taken, and how many that tick has taken. */
  lastSpawnTick: number;
  spawnTickCount: number;
}

/** Placement shared by every number drawn over the player's head. */
export interface OverheadNumberPlacement {
  readonly fontSize: number;
  /** Clear the prayer overhead icon rather than sitting over it. */
  readonly abovePrayerIcon: boolean;
  /** Screen-pixel nudge off the anchor. Positive is right and UP. */
  readonly offsetX: number;
  readonly offsetY: number;
}

export interface TickCounterPresentation extends OverheadNumberPlacement {
  /** Cycle length: the counter runs 1..max. */
  readonly max: number;
  /** The tick the count shows as 1. */
  readonly origin?: number;
  readonly colors?: TickColorOverrides;
  /** Shown in place of the cycle: a lesson's own count. */
  readonly count?: TickCounterNumber;
}

/** The player's overhead numbers; null hides one. */
export interface PlayerOverheadNumbers {
  readonly tickCounter: TickCounterPresentation | null;
  readonly attackCooldown: OverheadNumberPlacement | null;
}

interface OverheadNumberEntry {
  placement: OverheadNumberPlacement;
  text: string;
  textColor: string;
  key: string;
}

interface OverheadTextEntry {
  anchor: OverheadTextAnchor;
  text: string;
  textColor: string;
  segments?: readonly OverheadTextSegment[];
  plugin?: EncounterPluginKey;
  expiryTick: number;
}

/**
 * 16px digit advances, in px, of RuneLite's RS Small (the default dynamic-overlay font, which TzHaar
 * HP Tracker measures its string with) and RS Bold (which it draws in, the same face and advances as
 * our 'RuneScape Bold 12'), from the fonts' hmtx tables (RuneLite runescape_small.ttf and
 * runescape_bold.ttf, BSD-2).
 */
const RS_SMALL_DIGIT_ADVANCES = [7, 4, 7, 6, 5, 6, 7, 6, 7, 7] as const;
const RS_BOLD_DIGIT_ADVANCES = [9, 7, 9, 8, 8, 8, 9, 7, 9, 9] as const;
/** RS Small's line height at 16px (ascent 11 + descent 1), TzHaar HP Tracker's stacking step. */
const HP_TEXT_STACK_LINE_HEIGHT = 12;
/** How far the overhead text layer's 16px line box reaches below the baseline ('RuneScape Bold 12' descent 18.75%). */
const OVERHEAD_TEXT_DESCENT = 3;

/** The key of an NPC's bar in the render queue. */
export function npcHealthBarKey(npcId: string): string {
  return `npc-healthbar-${npcId}`;
}

function digitsWidth(text: string, advances: readonly number[]): number {
  let width = 0;
  for (let index = 0; index < text.length; index++) width += advances[text.charCodeAt(index) - 48] ?? 0;
  return width;
}

/**
 * Extracted UI overlay renderer: hitsplats, health bar, and prayer overhead icons.
 */
export class UIOverlayRenderer {
  /**
   * Hitsplats one actor can show from a single tick's updates: the first four render and the rest
   * are dropped (osrs-docs, "Hit mask", Hits, MIT).
   */
  private static readonly MAX_HITSPLATS_PER_TICK = 4;
  /** The attached XP drops' height cap, 140 units. */
  private static readonly XP_DROP_MAX_HEIGHT = 140 / 128;
  /** The tallest skill icon in an XP drop, in pixels. */
  private static readonly XP_DROP_ROW_HEIGHT = 25;
  /** Each hit refreshes its target's bar for the head bar lifetime. */
  private static readonly HEALTHBAR_DURATION_TICKS = HEAD_BAR_DURATION_TICKS;
  /** Players always get head bar type 0 in the captures, as do NPCs whose type names no other. */
  private static readonly DEFAULT_HEAD_BAR = headBarSprites(DEFAULT_HEAD_BAR_TYPE);
  private static readonly OSRS_HEALTHBAR_HEIGHT = 7;
  private static readonly OSRS_HITSPLAT_SIZE = 24;
  private static readonly OSRS_HITSPLAT_FONT_SIZE = 16;
  private static readonly OSRS_OVERHEAD_ICON_SIZE = 25;
  private static readonly OSRS_OVERHEAD_TEXT_COLOR = '#ffff00';
  private static readonly OSRS_OVERHEAD_TEXT_FONT_SIZE = 16;
  private static readonly OVERHEAD_NUMBER_GAP = 2;
  // Twice the bitmap font's own size, so its pixels stay whole.
  private static readonly PLAYER_COUNTER_FONT_SIZE = 32;
  private static readonly PLAYER_COUNTER_OFFSET = 34;
  /** TzHaar HP's "Above HP bar" clearance over the bar: 25 model units (logical height + 40 vs + 15). */
  private static readonly HP_TEXT_ABOVE_BAR_HEIGHT = 25 / 128;
  // The Attack Timer Metronome plugin-hub default color.
  private static readonly ATTACK_COOLDOWN_TICKS_COLOR = '#00ffff';

  private static readonly PLAYER_HEAD_WORLD_HEIGHT = 2.2;

  /**
   * Height for hitsplats: OSRS draws hitsplats at `actor.defaultHeight / 2`
   * while overheads/health bars are at `actor.defaultHeight + 15`.
   * defaultHeight=200, so hitsplats go at 100 vs overheads at 215.
   * Ratio: 100/215 ≈ 0.465 of HEAD height.
   */
  private static readonly PLAYER_MODEL_CENTER_HEIGHT = UIOverlayRenderer.PLAYER_HEAD_WORLD_HEIGHT * (100 / 215);

  /**
   * Multi-hitsplat screen offsets in pixels:
   *   Hitsplat 0: (0, 0)     — center
   *   Hitsplat 1: (0, -20)   — above center
   *   Hitsplat 2: (-15, -10) — left
   *   Hitsplat 3: (+15, -10) — right
   */
  private static readonly HITSPLAT_OFFSETS: ReadonlyArray<{ dx: number; dy: number }> = [
    { dx: 0, dy: 0 },
    { dx: 0, dy: -20 },
    { dx: -15, dy: -10 },
    { dx: 15, dy: -10 },
  ];

  /**
   * Four fixed slots fill round-robin and never move during a hitsplat's lifetime. Past the first
   * four in one tick an actor's hitsplats are dropped; when the slots are full of earlier ticks'
   * hitsplats, a new one replaces the earliest to expire. The offsets and that cross-tick
   * replacement are retained unsourced values.
   */
  // Per-actor hitsplat + health bar state (player + NPCs)
  private actorHitsplatState = new Map<string, ActorHitsplatState>();
  private overheadTextState = new Map<string, OverheadTextEntry>();
  private lastObservedTick = Number.NEGATIVE_INFINITY;
  private terrainHeights: Int32Array[] | null = null;
  private npcOverlayHeights = new Map<string, NpcOverlayHeights>();
  /** Each NPC type's head bar, from the scene's declared render config, by NPC type id. */
  private headBarsByNpcType = new Map<number, HeadBarSprites>();
  private npcHeldPositions: ReadonlyMap<string, readonly [number, number]> = new Map();

  setTerrainHeights(heights: Int32Array[] | null): void {
    this.terrainHeights = heights;
  }

  setNpcOverlayHeights(heights: Map<string, NpcOverlayHeights>): void {
    this.npcOverlayHeights = heights;
  }

  /**
   * The head bar type of each NPC type that does not use type 0, from the encounter's render config.
   * Kept apart from the model geometry so a bar has its type in 2D, and before or without its model.
   */
  setNpcHeadBarTypes(types: ReadonlyMap<number, HeadBarType>): void {
    this.headBarsByNpcType = new Map([...types].map(([npcTypeId, type]) => [npcTypeId, headBarSprites(type)]));
  }

  /**
   * Model positions, by snapshot id, of NPCs a spawn clip's movement hold draws off the server's
   * route this frame (see `NpcInstanceManager.getHeldPosition`).
   */
  setNpcHeldPositions(positions: ReadonlyMap<string, readonly [number, number]>): void {
    this.npcHeldPositions = positions;
  }

  update(currentTick: number, events: GameEvent[]): void {
    if (currentTick < this.lastObservedTick) {
      this.actorHitsplatState.clear();
      this.overheadTextState.clear();
    }
    this.lastObservedTick = currentTick;

    // In event order: a despawn clears what the old actor showed, and an actor reusing its id later in
    // the same batch (a practice jump's replacement boss) keeps its own splats, bar and text.
    for (const event of events) {
      if (isCoreEvent(event, 'actor_despawned')) {
        this.actorHitsplatState.delete(event.actorId);
        this.overheadTextState.delete(UIOverlayRenderer.overheadAnchorKey({ kind: 'actor', actorId: event.actorId }));
      } else if (isCoreEvent(event, 'hitsplat_spawned')) {
        this.recordHitsplat(event);
      } else if (isCoreEvent(event, 'overhead_text')) {
        this.recordOverheadText(event);
      }
    }
    this.expireHitsplatSlots(currentTick);
    this.pruneInactiveActorState(currentTick);
    this.pruneInactiveOverheadTextState(currentTick);
  }

  dispose(): void {
    this.actorHitsplatState.clear();
    this.overheadTextState.clear();
    this.terrainHeights = null;
    this.npcOverlayHeights = new Map();
    this.npcHeldPositions = new Map();
    this.lastObservedTick = Number.NEGATIVE_INFINITY;
  }

  buildOverheadTexts(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    interpolatedTick: number,
    interpFraction = 0,
    openingDialogue?: { readonly actorId: string; readonly text: string },
  ): void {
    if (openingDialogue) {
      const anchor = { kind: 'actor', actorId: openingDialogue.actorId } as const;
      const key = UIOverlayRenderer.overheadAnchorKey(anchor);
      if (!this.overheadTextState.has(key)) {
        this.appendOverheadText(queue, projection, state, interpFraction, key, {
          anchor,
          text: openingDialogue.text,
          textColor: UIOverlayRenderer.OSRS_OVERHEAD_TEXT_COLOR,
        });
      }
    }
    for (const [key, entry] of this.overheadTextState) {
      if (interpolatedTick >= entry.expiryTick) continue;
      this.appendOverheadText(queue, projection, state, interpFraction, key, entry);
    }
  }

  private appendOverheadText(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    interpFraction: number,
    key: string,
    { anchor, text, textColor, segments }: Pick<OverheadTextEntry, 'anchor' | 'text' | 'textColor' | 'segments'>,
  ): void {
    const screenPos = this.projectOverheadText(anchor, projection, state, interpFraction);
    if (!screenPos) return;

    if (!queue.overheadTexts) queue.overheadTexts = [];
    queue.overheadTexts.push({
      ...screenPos,
      text,
      textColor,
      ...(segments ? { segments } : {}),
      fontSize: UIOverlayRenderer.OSRS_OVERHEAD_TEXT_FONT_SIZE,
      key,
    });
  }

  buildPrayerOverheads(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    visualPos: [number, number],
  ): void {
    this.pushPrayerOverhead(queue, projection, state.activePrayer, visualPos, 'prayer-overhead-player');
  }

  /**
   * The training ghost's overheads, hung off the ghost's own head anchor beside (never in place of)
   * the player's, and faded with it: its prayer icon, and over that its speech in the overhead text
   * style (keys `prayer-overhead-ghost` and `ghost-speech`). The speech stands a gap above the icon,
   * or above the head with no prayer up, and never lower than `ceilingY` (in screen pixels) when
   * given, which keeps it clear of the 2D marker's label.
   */
  buildGhostOverheads(
    queue: RenderQueue,
    projection: Projection2D,
    {
      prayer,
      speech,
      visualPos,
      opacity,
      ceilingY,
    }: {
      readonly prayer: PrayerType | null;
      readonly speech: string | null;
      readonly visualPos: readonly [number, number];
      readonly opacity: number;
      readonly ceilingY?: number;
    },
  ): void {
    const hasIcon = this.pushPrayerOverhead(queue, projection, prayer, visualPos, 'prayer-overhead-ghost', opacity);
    if (speech)
      this.pushSpeech(queue, projection, { speech, visualPos, hasIcon, key: 'ghost-speech', opacity, ceilingY });
  }

  /**
   * The local player's presentation-only speech (training's demonstrator, `PlayerSpeechInput`), placed
   * as the ghost's is: a gap above the player's prayer icon (`buildPrayerOverheads`), or above the
   * head with none, in the overhead text style (key `player-speech`). `ceilingY` is the top of the
   * player's overhead numbers (`buildOverheadNumbers`), which it then stands clear of.
   */
  buildPlayerSpeech(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    visualPos: readonly [number, number],
    speech: string | null,
    ceilingY: number | null = null,
  ): void {
    if (!speech) return;
    const hasIcon = UIOverlayRenderer.prayerOverheadIconPath(state) !== undefined;
    this.pushSpeech(queue, projection, {
      speech,
      visualPos,
      hasIcon,
      key: 'player-speech',
      ...(ceilingY === null ? {} : { ceilingY }),
    });
  }

  /**
   * The local player's overhead chat from the simulation: an `overhead_text` event anchored on the
   * player, as the game's Say mask (the Great Olm's "Burn with me!"), while it lasts. Placed as
   * {@link buildPlayerSpeech} places speech, in the event's color (key `player-overhead-text`).
   */
  buildPlayerOverheadText(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    visualPos: readonly [number, number],
    interpolatedTick: number,
    ceilingY: number | null = null,
    overheadTextPlugins?: readonly EncounterPluginKey[],
  ): void {
    this.pushPlayerOverheadText(queue, projection, {
      actorId: PLAYER_ACTOR_ID,
      visualPos,
      interpolatedTick,
      hasIcon: UIOverlayRenderer.prayerOverheadIconPath(state) !== undefined,
      key: 'player-overhead-text',
      ceilingY,
      overheadTextPlugins,
    });
  }

  private pushPlayerOverheadText(
    queue: RenderQueue,
    projection: Projection2D,
    {
      actorId,
      visualPos,
      interpolatedTick,
      hasIcon,
      key,
      ceilingY = null,
      overheadTextPlugins,
    }: {
      readonly actorId: ActorId;
      readonly visualPos: readonly [number, number];
      readonly interpolatedTick: number;
      readonly hasIcon: boolean;
      readonly key: string;
      readonly ceilingY?: number | null;
      readonly overheadTextPlugins?: readonly EncounterPluginKey[];
    },
  ): void {
    const entry = this.overheadTextState.get(UIOverlayRenderer.overheadAnchorKey({ kind: 'actor', actorId }));
    if (!entry || interpolatedTick >= entry.expiryTick) return;
    if (entry.plugin && !overheadTextPlugins?.includes(entry.plugin)) return;
    this.pushSpeech(queue, projection, {
      speech: entry.text,
      visualPos,
      hasIcon,
      key,
      textColor: entry.textColor,
      ...(entry.segments ? { segments: entry.segments } : {}),
      ...(ceilingY === null ? {} : { ceilingY }),
    });
  }

  /**
   * A simulated partner's overheads by the rules of the live player's, at its own drawn position: its prayer
   * icon, what it says, its hitsplats and, while a hit shows it, its health bar.
   */
  buildPartnerOverheads(
    queue: RenderQueue,
    projection: Projection2D,
    { id: actorId, hp, maxHp, activePrayer }: Pick<PartnerState, 'id' | 'hp' | 'maxHp' | 'activePrayer'>,
    visualPos: readonly [number, number],
    interpolatedTick: number,
    overheadTextPlugins?: readonly EncounterPluginKey[],
  ): void {
    const hasIcon = this.pushPrayerOverhead(queue, projection, activePrayer, visualPos, `prayer-overhead-${actorId}`);
    this.pushPlayerOverheadText(queue, projection, {
      actorId,
      visualPos,
      interpolatedTick,
      hasIcon,
      key: `${actorId}-overhead-text`,
      overheadTextPlugins,
    });
    this.pushPlayerHitsplats(queue, projection, actorId, visualPos, interpolatedTick, `hitsplat-${actorId}-slot-`);
    const player = { actorId, hp, maxHp, key: `${actorId}-healthbar` };
    this.pushPlayerHealthBar(queue, projection, player, visualPos, interpolatedTick);
  }

  /** One line of overhead speech over the head at `visualPos`, a gap above its prayer icon when it has one. */
  private pushSpeech(
    queue: RenderQueue,
    projection: Projection2D,
    {
      speech,
      visualPos,
      hasIcon,
      key,
      opacity,
      ceilingY,
      textColor = UIOverlayRenderer.OSRS_OVERHEAD_TEXT_COLOR,
      segments,
    }: {
      readonly speech: string;
      readonly visualPos: readonly [number, number];
      readonly hasIcon: boolean;
      readonly key: string;
      readonly opacity?: number;
      readonly ceilingY?: number;
      readonly textColor?: string;
      readonly segments?: readonly OverheadTextSegment[];
    },
  ): void {
    const head = this.headAnchor(projection, visualPos);
    if (!head) return;
    const gap = UIOverlayRenderer.OVERHEAD_NUMBER_GAP;
    // The overhead text layer stands each line box on its screenY.
    const below = head.y - (hasIcon ? UIOverlayRenderer.OSRS_OVERHEAD_ICON_SIZE : 0) - gap;
    if (!queue.overheadTexts) queue.overheadTexts = [];
    queue.overheadTexts.push({
      screenX: head.x,
      screenY: ceilingY === undefined ? below : Math.min(below, ceilingY - gap),
      text: speech,
      textColor,
      ...(segments ? { segments } : {}),
      fontSize: UIOverlayRenderer.OSRS_OVERHEAD_TEXT_FONT_SIZE,
      key,
      ...(opacity === undefined ? {} : { opacity }),
    });
  }

  /** An encounter's counter, large and to the right of the head, clear of the prayer icon and what stands over it. */
  buildPlayerCounter(
    queue: RenderQueue,
    projection: Projection2D,
    visualPos: readonly [number, number],
    { text, color }: { readonly text: string; readonly color: string },
  ): void {
    const head = this.headAnchor(projection, visualPos);
    if (!head) return;
    if (!queue.overheadTexts) queue.overheadTexts = [];
    queue.overheadTexts.push({
      screenX: head.x + UIOverlayRenderer.PLAYER_COUNTER_OFFSET,
      screenY: head.y - UIOverlayRenderer.OVERHEAD_NUMBER_GAP,
      text,
      textColor: color,
      fontSize: UIOverlayRenderer.PLAYER_COUNTER_FONT_SIZE,
      key: 'player-counter',
    });
  }

  /** The screen point of the head of a player-sized actor standing at `visualPos`, or null off screen. */
  private headAnchor(projection: Projection2D, visualPos: readonly [number, number]): Vec2 | null {
    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, visualPos[0], visualPos[1]) / 128;
    return projection.tileToScreen({
      x: visualPos[0] + 0.5,
      y: visualPos[1] + 0.5,
      level: terrainHeight + UIOverlayRenderer.PLAYER_HEAD_WORLD_HEIGHT,
    });
  }

  /** Pushes `prayer`'s overhead icon over the head at `visualPos`; false when it has none or is off screen. */
  private pushPrayerOverhead(
    queue: RenderQueue,
    projection: Projection2D,
    prayer: PrayerType | null,
    visualPos: readonly [number, number],
    key: string,
    opacity?: number,
  ): boolean {
    const iconPath = prayer ? PRAYER_OVERHEAD_ICON_PATHS[prayer] : undefined;
    if (!iconPath) return false;

    const screenPos = this.headAnchor(projection, visualPos);
    if (!screenPos) return false;

    const iconSize = UIOverlayRenderer.OSRS_OVERHEAD_ICON_SIZE;

    if (!queue.overheadIcons) {
      queue.overheadIcons = [];
    }

    queue.overheadIcons.push({
      screenX: screenPos.x,
      screenY: screenPos.y - iconSize / 2,
      iconPath,
      key,
      width: iconSize,
      height: iconSize,
      ...(opacity === undefined ? {} : { opacity }),
    });
    return true;
  }

  buildHitsplats(
    queue: RenderQueue,
    projection: Projection2D,
    _state: SimulationState,
    visualPos: [number, number],
    interpolatedTick: number,
  ): void {
    this.pushPlayerHitsplats(queue, projection, PLAYER_ACTOR_ID, visualPos, interpolatedTick, 'hitsplat-slot-');
  }

  /** The live splats of a player-sized actor drawn at `visualPos`. */
  private pushPlayerHitsplats(
    queue: RenderQueue,
    projection: Projection2D,
    actorId: ActorId,
    visualPos: readonly [number, number],
    interpolatedTick: number,
    keyPrefix: string,
  ): void {
    const actorState = this.actorHitsplatState.get(actorId);
    if (!actorState) return;
    const hasAny = actorState.slots.some((s) => s !== null);
    if (!hasAny) return;

    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, visualPos[0], visualPos[1]) / 128;
    const modelCenterZ = terrainHeight + UIOverlayRenderer.PLAYER_MODEL_CENTER_HEIGHT;

    const screenPos = projection.tileToScreen({
      x: visualPos[0] + 0.5,
      y: visualPos[1] + 0.5,
      level: modelCenterZ,
    });
    if (!screenPos) return;

    UIOverlayRenderer.pushHitsplatSlots(queue, actorState, screenPos, interpolatedTick, keyPrefix);
  }

  /**
   * Queues an actor's live splats around `screenPos`. A splat goes the moment its display cycles run
   * out, between ticks too: slots are only pruned on the tick, so a 50-cycle splat would otherwise
   * stand for 60.
   */
  private static pushHitsplatSlots(
    queue: RenderQueue,
    actorState: ActorHitsplatState,
    screenPos: { x: number; y: number },
    interpolatedTick: number,
    keyPrefix: string,
  ): void {
    if (!queue.hitsplats) queue.hitsplats = [];
    for (let slotIdx = 0; slotIdx < 4; slotIdx++) {
      const h = actorState.slots[slotIdx];
      if (!h || interpolatedTick >= h.expiryTick) continue;
      const elapsed = interpolatedTick - h.spawnTick;
      const progress = Math.min(elapsed / (h.expiryTick - h.spawnTick), 1);
      const offset = UIOverlayRenderer.HITSPLAT_OFFSETS[slotIdx];
      queue.hitsplats.push({
        screenX: screenPos.x + offset.dx,
        screenY: screenPos.y + offset.dy,
        amount: h.amount,
        type: h.type,
        key: `${keyPrefix}${slotIdx}`,
        progress,
        width: UIOverlayRenderer.OSRS_HITSPLAT_SIZE,
        height: UIOverlayRenderer.OSRS_HITSPLAT_SIZE,
        fontSize: UIOverlayRenderer.OSRS_HITSPLAT_FONT_SIZE,
      });
    }
  }

  buildHealthBar(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    visualPos: [number, number],
    interpolatedTick: number,
  ): void {
    const { playerHP: hp, maxHP: maxHp } = state;
    const player = { actorId: PLAYER_ACTOR_ID, hp, maxHp, key: 'player-healthbar' };
    this.pushPlayerHealthBar(queue, projection, player, visualPos, interpolatedTick);
  }

  /** The health bar of a player-sized actor drawn at `visualPos`, for as long as its last hit shows one. */
  private pushPlayerHealthBar(
    queue: RenderQueue,
    projection: Projection2D,
    player: { readonly actorId: ActorId; readonly hp: number; readonly maxHp: number; readonly key: string },
    visualPos: readonly [number, number],
    interpolatedTick: number,
  ): void {
    const actorState = this.actorHitsplatState.get(player.actorId);
    if (!actorState || interpolatedTick > actorState.healthBarVisibleUntilTick) return;

    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, visualPos[0], visualPos[1]) / 128;
    const barWorldZ = terrainHeight + UIOverlayRenderer.PLAYER_HEAD_WORLD_HEIGHT;

    const screenPos = projection.tileToScreen({
      x: visualPos[0] + 0.5,
      y: visualPos[1] + 0.5,
      level: barWorldZ,
    });
    if (!screenPos) return;

    const elapsed =
      interpolatedTick - (actorState.healthBarVisibleUntilTick - UIOverlayRenderer.HEALTHBAR_DURATION_TICKS);
    const progress = Math.min(elapsed / UIOverlayRenderer.HEALTHBAR_DURATION_TICKS, 1);

    const ratio = player.maxHp > 0 ? Math.max(0, player.hp / player.maxHp) : 1;

    if (!queue.healthBars) {
      queue.healthBars = [];
    }

    queue.healthBars.push({
      screenX: screenPos.x,
      screenY: screenPos.y + UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
      ratio,
      width: UIOverlayRenderer.DEFAULT_HEAD_BAR.width,
      height: UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
      frontUrl: UIOverlayRenderer.DEFAULT_HEAD_BAR.front,
      backUrl: UIOverlayRenderer.DEFAULT_HEAD_BAR.back,
      key: player.key,
      progress,
    });
  }

  /**
   * Shifted by one tick so the bar reaches full black on the FINAL cooldown
   * tick (remaining == 1) rather than on the ready tick: the auto-attack fires
   * on the ready tick and refills the bar in the same frame, so an unshifted
   * bar would never show empty.
   */
  private static attackCooldownRatio(nextAttackTick: number, attackSpeed: number, currentTick: number): number | null {
    const remaining = nextAttackTick - currentTick;
    if (remaining <= 0) return null;
    return Math.max(0, Math.min(1, (remaining - 1) / Math.max(1, attackSpeed - 1)));
  }

  /** Center y of the bar `row` places below a health bar anchored at `anchorY`; row 1 sits flush beneath it. */
  private static stackedBarY(anchorY: number, row: number): number {
    return anchorY + UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT + (UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT + 2) * row;
  }

  buildPlayerAttackTimerBar(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    visualPos: [number, number],
    _interpolatedTick: number,
  ): void {
    const ratio = UIOverlayRenderer.attackCooldownRatio(
      state.playerNextAttackTick,
      state.playerAttackSpeed,
      state.currentTick,
    );
    if (ratio === null) return;

    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, visualPos[0], visualPos[1]) / 128;
    const barWorldZ = terrainHeight + UIOverlayRenderer.PLAYER_HEAD_WORLD_HEIGHT;

    const screenPos = projection.tileToScreen({
      x: visualPos[0] + 0.5,
      y: visualPos[1] + 0.5,
      level: barWorldZ,
    });
    if (!screenPos) return;

    if (!queue.timerBars) queue.timerBars = [];
    queue.timerBars.push({
      screenX: screenPos.x,
      screenY: UIOverlayRenderer.stackedBarY(screenPos.y, 1),
      ratio,
      width: UIOverlayRenderer.DEFAULT_HEAD_BAR.width,
      height: UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
      key: 'player-attack-timer-metronome',
    });
  }

  /**
   * Every player overhead number (Tick Counter, attack cooldown) is laid out
   * here together so they share placement rules and stack instead of overlapping.
   *
   * Each number's preferred spot is centered on the prayer icon slot, or, with
   * `abovePrayerIcon`, a gap above whatever the slot holds, in SCREEN pixels:
   * the icon is a fixed 25px sprite at every camera distance, so a world-space
   * gap sized to clear it up close shrinks to nothing zoomed out. Overlaying
   * the icon only reads as "on top" because the tick-counter layer is stacked
   * above the icon layer in RenderViewport{,3D}.
   *
   * Visible numbers then stack upward in order (on-icon before above-icon, the
   * Tick Counter first), each clearing the one below. Offsets are manual nudges
   * applied after stacking, so they can reintroduce overlap.
   *
   * Returns the stack's top in screen pixels (before the nudges), for the player's speech to clear;
   * null when it draws none.
   */
  buildOverheadNumbers(
    queue: RenderQueue,
    projection: Projection2D,
    state: SimulationState,
    visualPos: [number, number],
    { tickCounter, attackCooldown }: PlayerOverheadNumbers,
  ): number | null {
    const entries: OverheadNumberEntry[] = [];
    if (tickCounter && tickCounter.max > 0) {
      const { value, max } = tickCounterNumber(
        state.currentTick,
        tickCounter.max,
        tickCounter.origin,
        tickCounter.count,
      );
      if (value !== null) {
        entries.push({
          placement: tickCounter,
          text: value.toString(),
          textColor: resolveTickColor(value, max, tickCounter.colors),
          key: 'player-tick-counter',
        });
      }
    }
    const cooldownRemaining = state.playerNextAttackTick - state.currentTick;
    if (attackCooldown && cooldownRemaining > 0) {
      entries.push({
        placement: attackCooldown,
        text: cooldownRemaining.toString(),
        textColor: UIOverlayRenderer.ATTACK_COOLDOWN_TICKS_COLOR,
        key: 'player-attack-cooldown-ticks',
      });
    }
    if (entries.length === 0) return null;

    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, visualPos[0], visualPos[1]) / 128;
    const headWorldZ = terrainHeight + UIOverlayRenderer.PLAYER_HEAD_WORLD_HEIGHT;

    const screenPos = projection.tileToScreen({
      x: visualPos[0] + 0.5,
      y: visualPos[1] + 0.5,
      level: headWorldZ,
    });
    if (!screenPos) return null;

    // buildPrayerOverheads hangs its icon off the same head anchor, occupying
    // the one icon-height directly above it. On-icon numbers use the slot's
    // center whether or not a prayer is up, so toggling one never nudges them.
    // Numbers render centered on their y, hence the half-heights.
    const iconSlotCentre = screenPos.y - UIOverlayRenderer.OSRS_OVERHEAD_ICON_SIZE / 2;
    const iconClearance = UIOverlayRenderer.prayerOverheadIconPath(state)
      ? UIOverlayRenderer.OSRS_OVERHEAD_ICON_SIZE
      : 0;
    const gap = UIOverlayRenderer.OVERHEAD_NUMBER_GAP;

    if (!queue.tickCounters) queue.tickCounters = [];
    // Stable sort: on-icon numbers stay in insertion order below above-icon ones.
    entries.sort((a, b) => Number(a.placement.abovePrayerIcon) - Number(b.placement.abovePrayerIcon));
    let stackTop = Number.POSITIVE_INFINITY;
    for (const { placement, ...text } of entries) {
      const { fontSize, abovePrayerIcon, offsetX, offsetY } = placement;
      const preferredY = abovePrayerIcon ? screenPos.y - iconClearance - fontSize / 2 - gap : iconSlotCentre;
      const y = Math.min(preferredY, stackTop - gap - fontSize / 2);
      stackTop = y - fontSize / 2;
      queue.tickCounters.push({
        ...text,
        screenX: screenPos.x + offsetX,
        // Negated because the setting is authored in the direction its stepper's
        // arrows point: up is positive, while screen y grows downward.
        screenY: y - offsetY,
        fontSize,
      });
    }
    return stackTop;
  }

  private static prayerOverheadIconPath(state: SimulationState): string | undefined {
    const { activePrayer } = state;
    if (!activePrayer) return undefined;
    return PRAYER_OVERHEAD_ICON_PATHS[activePrayer];
  }

  private recordOverheadText(event: Extract<GameEvent, { type: 'overhead_text' }>): void {
    const key = UIOverlayRenderer.overheadAnchorKey(event.anchor);
    const text = event.overheadText.trim();
    if (text.length === 0 || event.durationCycles <= 0) {
      this.overheadTextState.delete(key);
      return;
    }

    this.overheadTextState.set(key, {
      anchor: event.anchor,
      text: event.overheadText,
      textColor: event.overheadTextColor ?? UIOverlayRenderer.OSRS_OVERHEAD_TEXT_COLOR,
      ...(event.overheadTextSegments ? { segments: event.overheadTextSegments } : {}),
      ...(event.overheadTextPlugin ? { plugin: event.overheadTextPlugin } : {}),
      expiryTick: event.tick + event.durationCycles / CLIENT_CYCLES_PER_TICK,
    });
  }

  private pruneInactiveOverheadTextState(currentTick: number): void {
    for (const [key, entry] of this.overheadTextState) {
      if (currentTick >= entry.expiryTick) {
        this.overheadTextState.delete(key);
      }
    }
  }

  /**
   * Interpolated NPC center in tile units, matching the per-frame model
   * render position (see NpcInstanceManager.syncInstances) so overhead
   * overlays glide with the NPC instead of snapping to the true sim tile.
   */
  private interpolatedNpcCenter(
    npc: NpcSnapshot,
    interpFraction: number,
    currentTick: number,
  ): { cx: number; cy: number } {
    const half = npc.size / 2;
    const [x, y] =
      this.npcHeldPositions.get(npc.id) ??
      (interpFraction > 0 || npcCrawlProgress(npc, interpFraction, currentTick) !== null
        ? interpolateNpcPosition(npc, interpFraction, currentTick)
        : npc.position);
    return { cx: x + half, cy: y + half };
  }

  private npcBarAnchor(
    npc: NpcSnapshot,
    projection: Projection2D,
    interpFraction: number,
    currentTick: number,
  ): { x: number; y: number; headBar: HeadBarSprites } | null {
    const { cx: npcCenterX, cy: npcCenterY } = this.interpolatedNpcCenter(npc, interpFraction, currentTick);
    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, npcCenterX, npcCenterY) / 128;
    const overlayHeights = this.npcOverlayHeights.get(npc.id);
    const barWorldZ = (overlayHeights?.baseHeight ?? terrainHeight) + (overlayHeights?.healthBarHeight ?? 1.5);
    const screenPos = projection.tileToScreen({ x: npcCenterX, y: npcCenterY, level: barWorldZ });
    if (!screenPos) return null;
    return {
      x: screenPos.x,
      y: screenPos.y,
      headBar: this.headBarsByNpcType.get(npc.npcTypeId) ?? UIOverlayRenderer.DEFAULT_HEAD_BAR,
    };
  }

  /** Whether the row under the health bar is a despawn timer's. A thrall expires too, but is untargetable and has no bar. */
  private static hasDespawnTimer(npc: NpcSnapshot): npc is NpcSnapshot & { spawnTick: number; despawnTick: number } {
    return (
      npc.alive &&
      npc.untargetable !== true &&
      npc.spawnTick != null &&
      npc.despawnTick != null &&
      npc.despawnTick > npc.spawnTick
    );
  }

  /** The NPC's charge bar while it is drawn: from its start until the NPC drops it or dies. */
  private static shownChargeBar(npc: NpcSnapshot, interpolatedTick: number): NpcSnapshot['chargeBar'] {
    const charge = npc.alive ? npc.chargeBar : undefined;
    return charge && charge.endTick > charge.startTick && interpolatedTick >= charge.startTick ? charge : undefined;
  }

  private projectOverheadText(
    anchor: OverheadTextAnchor,
    projection: Projection2D,
    state: SimulationState,
    interpFraction: number,
  ): { screenX: number; screenY: number } | null {
    // Dead-but-present NPCs still render: a boss keeps its snapshot entry for the
    // length of its death animation, and that window is exactly when Yama says his
    // parting line. Actors removed from the snapshot drop out via the find() miss.
    const npc = state.npcs.find((candidate) => candidate.id === anchor.actorId);
    if (!npc) return null;

    const { cx: npcCenterX, cy: npcCenterY } = this.interpolatedNpcCenter(npc, interpFraction, state.currentTick);
    const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, npcCenterX, npcCenterY) / 128;
    const overlayHeights = this.npcOverlayHeights.get(npc.id);
    // OSRS draws forced-chat directly BELOW the head health bar. Anchor the
    // text to the same head point as the bar (see buildNpcHealthBars), then
    // drop its baseline beneath the bar in screen space. The bar spans
    // [screenY + HEALTHBAR_HEIGHT, screenY + 2*HEALTHBAR_HEIGHT]; the overlay
    // span is bottom-anchored (translate(-50%,-100%)), so offset by the bar
    // depth plus one text line so the whole line clears it.
    const barWorldZ = (overlayHeights?.baseHeight ?? terrainHeight) + (overlayHeights?.healthBarHeight ?? 1.5);
    const screenPos = projection.tileToScreen({ x: npcCenterX, y: npcCenterY, level: barWorldZ });
    if (!screenPos) return null;
    return {
      screenX: screenPos.x,
      screenY:
        screenPos.y + UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT * 2 + UIOverlayRenderer.OSRS_OVERHEAD_TEXT_FONT_SIZE + 2,
    };
  }

  private static overheadAnchorKey(anchor: OverheadTextAnchor): string {
    return `actor:${anchor.actorId}`;
  }

  private recordHitsplat(hitsplatEvent: Extract<GameEvent, { type: 'hitsplat_spawned' }>): void {
    const actorId = hitsplatEvent.targetId;
    let actorState = this.actorHitsplatState.get(actorId);
    if (!actorState) {
      actorState = {
        slots: [null, null, null, null],
        roundRobin: 0,
        healthBarVisibleUntilTick: -1,
        lastSpawnTick: Number.NEGATIVE_INFINITY,
        spawnTickCount: 0,
      };
      this.actorHitsplatState.set(actorId, actorState);
    }

    const type = hitsplatEvent.maxHit
      ? 'max'
      : (hitsplatEvent.otherSource && OTHER_SOURCE_OVERLAY_TYPE[hitsplatEvent.hitsplatType]) ||
        // A recording can hold a type no longer emitted (`disease`); it draws as damage, as it did.
        (OVERLAY_TYPE_BY_HITSPLAT_TYPE[hitsplatEvent.hitsplatType] ?? 'damage');
    this.assignHitsplatSlot(actorState, hitsplatEvent.amount, type, hitsplatEvent.tick);
    actorState.healthBarVisibleUntilTick = hitsplatEvent.tick + UIOverlayRenderer.HEALTHBAR_DURATION_TICKS;
  }

  private expireHitsplatSlots(currentTick: number): void {
    for (const actorState of this.actorHitsplatState.values()) {
      for (let i = 0; i < 4; i++) {
        const slot = actorState.slots[i];
        if (slot && currentTick >= slot.expiryTick) {
          actorState.slots[i] = null;
        }
      }
    }
  }

  private pruneInactiveActorState(currentTick: number): void {
    for (const [actorId, actorState] of this.actorHitsplatState) {
      const hasActiveHitsplats = actorState.slots.some((slot) => slot !== null);
      const healthBarVisible = currentTick < actorState.healthBarVisibleUntilTick;
      if (!hasActiveHitsplats && !healthBarVisible) {
        this.actorHitsplatState.delete(actorId);
      }
    }
  }

  private assignHitsplatSlot(
    actorState: ActorHitsplatState,
    amount: number,
    type: HitsplatOverlayType,
    spawnTick: number,
  ): void {
    if (spawnTick !== actorState.lastSpawnTick) {
      actorState.lastSpawnTick = spawnTick;
      actorState.spawnTickCount = 0;
    }
    if (actorState.spawnTickCount >= UIOverlayRenderer.MAX_HITSPLATS_PER_TICK) return;
    actorState.spawnTickCount += 1;

    const expiryTick = spawnTick + HITSPLAT_DISPLAY_CYCLES[type] / CLIENT_CYCLES_PER_TICK;
    const entry: HitsplatEntry = { amount, type, spawnTick, expiryTick };

    const allOccupied = actorState.slots.every((s) => s !== null && s.expiryTick > spawnTick);
    const allExpired = actorState.slots.every((s) => s === null || s.expiryTick <= spawnTick);

    if (allOccupied) {
      let replaceIdx = 0;
      let earliestExpiry = actorState.slots[0]!.expiryTick;
      for (let i = 1; i < 4; i++) {
        if (actorState.slots[i]!.expiryTick < earliestExpiry) {
          earliestExpiry = actorState.slots[i]!.expiryTick;
          replaceIdx = i;
        }
      }
      actorState.slots[replaceIdx] = entry;
    } else {
      if (allExpired) {
        actorState.roundRobin = 0;
      }
      for (let i = 0; i < 4; i++) {
        const idx = actorState.roundRobin;
        actorState.roundRobin = (actorState.roundRobin + 1) % 4;
        const slot = actorState.slots[idx];
        if (slot === null || slot.expiryTick <= spawnTick) {
          actorState.slots[idx] = entry;
          break;
        }
      }
    }
  }

  buildNpcHitsplats(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: NpcSnapshot[],
    interpolatedTick: number,
    interpFraction = 0,
    currentTick = interpolatedTick - interpFraction,
  ): void {
    for (const npc of npcs) {
      const actorState = this.actorHitsplatState.get(npc.id);
      if (!actorState) continue;
      const hasAny = actorState.slots.some((s) => s !== null);
      if (!hasAny) continue;

      const { cx: npcCenterX, cy: npcCenterY } = this.interpolatedNpcCenter(npc, interpFraction, currentTick);
      const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, npcCenterX, npcCenterY) / 128;
      const overlayHeights = this.npcOverlayHeights.get(npc.id);
      const modelCenterZ = (overlayHeights?.baseHeight ?? terrainHeight) + (overlayHeights?.hitsplatHeight ?? 1.0);

      const screenPos = projection.tileToScreen({
        x: npcCenterX,
        y: npcCenterY,
        level: modelCenterZ,
      });
      if (!screenPos) continue;

      UIOverlayRenderer.pushHitsplatSlots(queue, actorState, screenPos, interpolatedTick, `hitsplat-${npc.id}-slot-`);
    }
  }

  buildNpcHealthBars(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: NpcSnapshot[],
    interpolatedTick: number,
    dyingActorIds: ReadonlySet<string>,
    interpFraction = 0,
    currentTick = interpolatedTick - interpFraction,
  ): void {
    for (const npc of npcs) {
      if (npc.chargeBar?.countsDown || !canShowNpcHealthBar(npc, interpolatedTick)) continue;
      const pinned = npc.alwaysShowHealthBar === true;
      const actorState = this.actorHitsplatState.get(npc.id);

      if (pinned) {
        // Shown, at 0 if need be, while the NPC stands (a queued death before its death animation) and
        // through the death animation; hidden once it is over.
        if (!isNpcStandingAt(npc, interpolatedTick * 30) && !dyingActorIds.has(npc.id)) continue;
      } else if (!actorState || interpolatedTick > actorState.healthBarVisibleUntilTick) {
        continue;
      }

      const anchor = this.npcBarAnchor(npc, projection, interpFraction, currentTick);
      if (!anchor) continue;

      let progress: number;
      if (pinned || !actorState) {
        // Pinned bars are fully visible, no fade.
        progress = 0;
      } else {
        const elapsed =
          interpolatedTick - (actorState.healthBarVisibleUntilTick - UIOverlayRenderer.HEALTHBAR_DURATION_TICKS);
        progress = Math.min(elapsed / UIOverlayRenderer.HEALTHBAR_DURATION_TICKS, 1);
      }
      const { hp, maxHp } = npc.healthBarVitals ?? npc;
      const { headBar } = anchor;
      // A gradual bar advances one unit a tick in the simulation; drawn, it moves through the tick.
      const filled = headBar.gradual
        ? Math.min(maxHp, hp + Math.min(1, Math.max(0, interpolatedTick - currentTick)))
        : hp;
      const ratio = maxHp > 0 ? Math.max(0, filled / maxHp) : 1;

      if (!queue.healthBars) queue.healthBars = [];
      queue.healthBars.push({
        screenX: anchor.x,
        screenY: anchor.y + UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
        ratio,
        width: headBar.width,
        height: headBar.height,
        frontUrl: headBar.front,
        backUrl: headBar.back,
        key: npcHealthBarKey(npc.id),
        progress,
      });
    }
  }

  /** Each NPC's overhead prayer icon (`NpcSnapshot.headIcon`), centred over its health bar's place. */
  buildNpcHeadIcons(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: NpcSnapshot[],
    interpFraction = 0,
    currentTick = 0,
  ): void {
    for (const npc of npcs) {
      if (!npc.alive || npc.headIcon === undefined || npc.hidden) continue;
      const iconPath = NPC_HEAD_ICON_PATHS[npc.headIcon];
      if (!iconPath) continue;
      const anchor = this.npcBarAnchor(npc, projection, interpFraction, currentTick);
      if (!anchor) continue;
      const iconSize = UIOverlayRenderer.OSRS_OVERHEAD_ICON_SIZE;
      if (!queue.overheadIcons) queue.overheadIcons = [];
      queue.overheadIcons.push({
        screenX: anchor.x,
        screenY: anchor.y - iconSize / 2 - 2,
        iconPath,
        key: `npc-head-icon-${npc.id}`,
        width: iconSize,
        height: iconSize,
      });
    }
  }

  buildNpcTimerBars(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: NpcSnapshot[],
    interpolatedTick: number,
    interpFraction = 0,
    currentTick = interpolatedTick - interpFraction,
  ): void {
    for (const npc of npcs) {
      const charge = UIOverlayRenderer.shownChargeBar(npc, interpolatedTick);
      if (charge) {
        const anchor = this.npcBarAnchor(npc, projection, interpFraction, currentTick);
        if (anchor) {
          const length = charge.endTick - charge.startTick;
          if (!queue.timerBars) queue.timerBars = [];
          queue.timerBars.push({
            screenX: anchor.x,
            // A countdown takes the health bar's own place.
            screenY: UIOverlayRenderer.stackedBarY(anchor.y, charge.countsDown ? 0 : 1),
            ratio: charge.countsDown
              ? Math.max(0, (charge.endTick - currentTick) / length)
              : Math.min(1, (interpolatedTick - charge.startTick) / length),
            width: charge.countsDown ? anchor.headBar.width : CHARGE_HEAD_BAR_WIDTH,
            height: UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
            key: `npc-chargebar-${npc.id}`,
          });
        }
      }
      const ratio = npcDespawnTimerRatio(npc, interpolatedTick);
      if (ratio === null) continue;
      const anchor = this.npcBarAnchor(npc, projection, interpFraction, currentTick);
      if (!anchor) continue;

      if (!queue.timerBars) queue.timerBars = [];
      queue.timerBars.push({
        screenX: anchor.x,
        // A charge takes the health bar's own place.
        screenY: UIOverlayRenderer.stackedBarY(anchor.y, charge ? 0 : 1),
        ratio,
        width: anchor.headBar.width,
        height: UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
        key: `npc-timerbar-${npc.id}`,
      });
    }
  }

  /**
   * TzHaar HP Tracker's number over each NPC given: its current hitpoints, none at 0, placed as the
   * plugin's overlay places it with its default fonts (TzhaarHPTrackerOverlay.drawHp):
   *
   * - Height: "Above HP bar" is the logical height + 40 units, 25 over our bar (logical height + 15),
   *   whether or not the bar shows; "Center" half the logical height; "Bottom" the ground.
   * - The baseline sits on that point. The plugin centers the string by the width it would have in
   *   RuneLite's dynamic-overlay font (RS Small) but draws it in RS Bold, so it starts at
   *   `x - trunc(smallWidth / 2)` and leans right of center.
   * - An NPC on the same south-west tile as one already drawn is written at the first one's point,
   *   one RS Small line (12px) higher for each NPC before it.
   */
  buildNpcHpTexts(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: readonly NpcSnapshot[],
    options: TzhaarHpTrackerOptions,
    interpFraction = 0,
    currentTick = 0,
  ): void {
    if (options.showHp === 'off') return;
    const stacks = new Map<string, { x: number; y: number; count: number }>();
    for (const npc of npcs) {
      const hp = Math.trunc(npc.hp);
      if (hp <= 0) continue;
      const text = String(hp);
      const stackKey = `${npc.position[0]},${npc.position[1]}`;
      let stack = stacks.get(stackKey);
      let lift = 0;
      if (stack) {
        lift = stack.count * HP_TEXT_STACK_LINE_HEIGHT;
        stack.count += 1;
      } else {
        const { cx, cy } = this.interpolatedNpcCenter(npc, interpFraction, currentTick);
        const terrainHeight = -getTerrainHeightInterpolated(this.terrainHeights, cx, cy) / 128;
        const heights = this.npcOverlayHeights.get(npc.id);
        const base = heights?.baseHeight ?? terrainHeight;
        const placement = tzhaarHpLocationFor(npc.npcTypeId, options.showHp);
        const level =
          placement === 'bottom'
            ? base
            : placement === 'center'
              ? base + (heights?.hitsplatHeight ?? 1.0)
              : base + (heights?.healthBarHeight ?? 1.5) + UIOverlayRenderer.HP_TEXT_ABOVE_BAR_HEIGHT;
        const screenPos = projection.tileToScreen({ x: cx, y: cy, level });
        if (!screenPos) continue;
        stack = { x: screenPos.x, y: screenPos.y, count: 1 };
        stacks.set(stackKey, stack);
      }
      if (!queue.overheadTexts) queue.overheadTexts = [];
      queue.overheadTexts.push({
        // The overhead text layer centers each string and stands its line box on screenY.
        screenX:
          stack.x -
          Math.trunc(digitsWidth(text, RS_SMALL_DIGIT_ADVANCES) / 2) +
          digitsWidth(text, RS_BOLD_DIGIT_ADVANCES) / 2,
        screenY: stack.y - lift + OVERHEAD_TEXT_DESCENT,
        text,
        textColor: tzhaarHpTextColor(npc, options),
        fontSize: UIOverlayRenderer.OSRS_OVERHEAD_TEXT_FONT_SIZE,
        key: `npc-hp-${npc.id}`,
      });
    }
  }

  /**
   * Where the "Customizable XP drops" plugin attaches a drop (l2-/template-plugin, BSD-2-Clause, at
   * 193e7539deb5, XpDropSceneOverlay): over the NPC's center, at its logical height but no higher than
   * 140 units, so a tall boss's drops stay in view. Ours moves up where it would cover the
   * NPC's health bar, whether or not the bar shows, so a drop does not jump when the bar appears.
   */
  buildXpDropAnchors(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: readonly NpcSnapshot[],
    interpFraction = 0,
    currentTick = 0,
  ): void {
    const anchors = new Map<string, ScreenPoint>();
    for (const npc of npcs) {
      const { cx, cy } = this.interpolatedNpcCenter(npc, interpFraction, currentTick);
      const heights = this.npcOverlayHeights.get(npc.id);
      const base = heights?.baseHeight ?? -getTerrainHeightInterpolated(this.terrainHeights, cx, cy) / 128;
      const logicalHeight = (heights?.hitsplatHeight ?? 1.0) * 2;
      const level = base + Math.min(logicalHeight, UIOverlayRenderer.XP_DROP_MAX_HEIGHT);
      const point = projection.tileToScreen({ x: cx, y: cy, level });
      if (!point) continue;
      let bottom = point.y + OVERHEAD_TEXT_DESCENT;
      const bar = this.npcBarAnchor(npc, projection, interpFraction, currentTick);
      if (bar) {
        // The viewports center the bar on this line (`HealthBarOverlay.screenY`).
        const barCenter = bar.y + UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT;
        const barTop = barCenter - bar.headBar.height / 2;
        const barBottom = barCenter + bar.headBar.height / 2;
        if (barTop < bottom && barBottom > bottom - UIOverlayRenderer.XP_DROP_ROW_HEIGHT) bottom = bar.y;
      }
      anchors.set(npc.id, { x: point.x, y: bottom });
    }
    queue.xpDropAnchors = anchors;
  }

  buildNpcAttackTimerBars(
    queue: RenderQueue,
    projection: Projection2D,
    npcs: NpcSnapshot[],
    currentTick: number,
    interpFraction = 0,
  ): void {
    for (const npc of npcs) {
      if (!npc.alive || !npc.attackTimer) continue;
      // A filling charge bar takes this row, and an NPC cannot attack while it charges. A countdown leaves the row free.
      const charge = UIOverlayRenderer.shownChargeBar(npc, currentTick + interpFraction);
      if (charge && !charge.countsDown) continue;
      const ratio = UIOverlayRenderer.attackCooldownRatio(
        npc.attackTimer.nextAttackTick,
        npc.attackTimer.attackSpeed,
        currentTick,
      );
      if (ratio === null) continue;
      const anchor = this.npcBarAnchor(npc, projection, interpFraction, currentTick);
      if (!anchor) continue;

      if (!queue.timerBars) queue.timerBars = [];
      queue.timerBars.push({
        screenX: anchor.x,
        screenY: UIOverlayRenderer.stackedBarY(anchor.y, UIOverlayRenderer.hasDespawnTimer(npc) ? 2 : 1),
        ratio,
        width: anchor.headBar.width,
        height: UIOverlayRenderer.OSRS_HEALTHBAR_HEIGHT,
        key: `npc-attack-timer-${npc.id}`,
      });
    }
  }
}
