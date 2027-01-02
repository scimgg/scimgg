import type { ActorFrameState } from '../../audio';
import type { ActorId } from '../../core/actors/types';
import type { EncounterSnapshot } from '../../core/encounters/snapshot';
import type { GameEvent } from '../../core/events/types';
import { DEFAULT_MALE_APPEARANCE } from '../../rs/model/PlayerModelLoader';
import type { SpotAnimModelLoader } from '../../rs/model/SpotAnimModelLoader';
import type { PartnerState } from '../../types/simulation';
import { type AnimationSystem, CLIENT_CYCLES_PER_TICK } from '../core/animation';
import type { Projection2D } from '../core/camera';
import { type NpcMesh3DCommand, nextContentsRevision, type RenderQueue } from '../core/commands';
import type { PlayerVisualState } from '../core/interpolation';
import {
  type PartnerLife,
  type PartnerTimeline,
  partnerIn,
  partnerLife,
  playerDeathClip,
} from '../core/partnerTimeline';
import { NO_MOVEMENT_BLOCK, PlayerMotion, type PlayerMotionClock } from '../core/playerMotion';
import { type PlayerMotionFacts, partnerMotionFacts } from '../core/playerMotionFacts';
import { recordedPlayerVisual } from '../core/replayPresentation';
import { type ColorRGBA, rgbaToCSS, type Vec2, vec2 } from '../core/types';
import { PlayerGraphicController } from '../effects/controllers/PlayerGraphicController';
import type { PlayerGraphicDescriptor } from '../effects/playerEffectDescriptors';
import type { ProjectileAimPosition } from '../effects/projectileAim';
import type { SpotAnimRenderer } from '../effects/SpotAnimRenderer';
import type { SpotAnimTransform } from '../effects/spotAnimTypes';
import { NAME_LABEL_CHARACTER_PX, nameLabel2D } from '../overlay/nameLabel';
import {
  OwnedPlayerBody,
  type PlayerBodyAssets,
  type PlayerBodyMesh,
  type PlayerBodyPose,
  type SorterCamera,
} from '../player/OwnedPlayerBody';
import type { PlayerAnimatedMeshData, PlayerAnimatedMeshPair } from '../player/PlayerAnimationController';
import { frameBasedSequence, resolvePlayerPrimary } from '../player/playerBody';
import { PlayerEventClips } from '../player/playerEventClips';

/** One line of a name label, so partners standing together can all be read. */
const LABEL_LINE_PX = 14;

/** A partner's posed faces, drawn as the live player's are: opaque ones sorted, translucent ones over them. */
class PartnerMesh implements PlayerBodyMesh {
  private pair: PlayerAnimatedMeshPair = { opaque: null, transparent: null };
  private contentsRevision = 0;

  write(pair: PlayerAnimatedMeshPair): void {
    this.pair = pair;
    this.contentsRevision = nextContentsRevision();
  }

  commands(actorId: ActorId, meshId: string, modelMatrix: Float32Array, zIndex: number): NpcMesh3DCommand[] {
    const command = (part: PlayerAnimatedMeshData, name: string): NpcMesh3DCommand => ({
      kind: 'mesh3d',
      meshId: `${meshId}-${name}`,
      materialId: 'osrs-npc',
      modelMatrix,
      positions: part.positions,
      normals: part.normals,
      perVertexHslColors: part.hslColors,
      perVertexAlphas: part.alphas,
      perVertexFaceBias: part.faceBias,
      uvs: part.uvs,
      perVertexTextureIds: part.textureIds,
      cullFace: 'back',
      zIndex,
      animated: true,
      contentsRevision: this.contentsRevision,
    });
    const { opaque, transparent } = this.pair;
    const commands: NpcMesh3DCommand[] = [];
    if (opaque) commands.push({ ...command(opaque, 'opaque'), depth: 'sorted', playerBody: actorId });
    if (transparent) commands.push({ ...command(transparent, 'transparent'), depth: 'read', blend: 'normal' });
    return commands;
  }
}

/** Drawn nearer to each other than this, in tiles, two players stand in the same place. */
const SAME_PLACE = 0.01;

/** Where and how a partner is drawn this frame. */
export interface PlacedPartner {
  readonly state: PartnerState;
  readonly visual: PlayerVisualState;
}

/** Where a replay is: the clips the partners play come from here. */
interface PartnerReplay {
  readonly timeline: PartnerTimeline;
  readonly throughFrameIndex: number;
}

interface PartnerActor {
  readonly body: OwnedPlayerBody<PartnerMesh>;
  /** What it does in live play, queued on the body. */
  readonly clips: PlayerEventClips;
  /** Its movement and turning in the 3D view; null in 2D, so a return to 3D starts afresh as the user's does. */
  motion: PlayerMotion | null;
  readonly graphicId: string;
  readonly graphic: PlayerGraphicController;
  /** `covered`: another player stands in the same place and is drawn instead. */
  placed: (PlacedPartner & { readonly life: PartnerLife; readonly covered: boolean }) | null;
}

export interface PartnerPlacementInput {
  readonly partners: readonly PartnerState[] | undefined;
  /** The user's drawn south-west position. */
  readonly userPosition: ProjectileAimPosition;
  /** Says how long a dead one's body stays, where its rules do; without it, the usual time. */
  readonly encounter?: EncounterSnapshot;
  /** The 3D view's clock; without it (in 2D) each one's path and facing alone place it, as they do the user. */
  readonly clock: PlayerMotionClock | undefined;
  /** How far (0..1) into the displayed tick the frame is. */
  readonly tickProgress: number;
  /** The displayed client cycle (30 per tick). */
  readonly cycle: number;
  /** Null in the 2D view, which plays no clips. */
  readonly animationSystem: AnimationSystem | null;
  readonly groundZ: (worldX: number, worldY: number) => number;
}

export interface PartnerBodiesInput {
  /** Pose every body without drawing it, so its clips and sounds go on. */
  readonly hidden: boolean;
  readonly deltaMs: number | undefined;
  readonly speedMultiplier: number;
  readonly animationSmoothing: boolean;
  readonly sorterCamera: SorterCamera | null;
  readonly zIndex: number;
}

export interface PartnerGraphicsInput {
  readonly currentTick: number;
  readonly interpolatedTick: number;
  readonly resolveGroundGraphicClearance: (worldX: number, worldY: number) => number;
  readonly spotAnimModelLoader: SpotAnimModelLoader | null;
}

/**
 * The scene's simulated partners (`SimulationState.partners`), each an ordinary opaque player with a body, pose,
 * gear and graphic of its own. The scene decides when each step runs, and asks here where a partner is
 * drawn whenever an actor id is not the user's or an NPC's. A partner is dropped, body and all, once the
 * state no longer lists it. With none, every step returns at once.
 *
 * A partner is drawn as the user would be given the same tiles, facing, gear and events, by the same
 * code: `PlayerMotion` moves it and `PlayerEventClips` plays its live clips. In replay its clips come from
 * the recording's `PartnerTimeline`.
 *
 * Of players in the same place the game draws one, and the user before anyone else. So a partner there has no body and
 * no graphic on it, while what it fires still flies. Its name stays.
 */
export class PartnerActors {
  private readonly actors = new Map<ActorId, PartnerActor>();
  /** The history shown; null live. */
  private replay: PartnerReplay | null = null;
  private cycle = 0;
  private groundZ: (worldX: number, worldY: number) => number = () => 0;

  constructor(private readonly renderer: SpotAnimRenderer) {}

  get isEmpty(): boolean {
    return this.actors.size === 0;
  }

  /**
   * Takes on the partners the state lists, drops the others, and works out where each is drawn. Runs before
   * anything that aims at, faces or rides one.
   */
  place({
    partners,
    userPosition,
    encounter,
    clock,
    tickProgress,
    cycle,
    animationSystem,
    groundZ,
  }: PartnerPlacementInput): void {
    for (const [actorId, actor] of this.actors) {
      if (partnerIn(partners, actorId)) continue;
      this.release(actor);
      this.actors.delete(actorId);
    }
    if (!partners) return;
    this.cycle = cycle;
    this.groundZ = groundZ;
    const taken = [userPosition];
    for (const partner of partners) {
      let actor = this.actors.get(partner.id);
      if (!actor) {
        actor = this.createActor(partner.id);
        this.actors.set(partner.id, actor);
      }
      const visual = this.move(actor, partnerMotionFacts(partner), clock, tickProgress);
      const life = partnerLife(partner, cycle, () => playerDeathClip(animationSystem, frameBasedSequence), encounter);
      const [x, y] = visual.position;
      const covered = taken.some((other) => Math.hypot(other[0] - x, other[1] - y) < SAME_PLACE);
      if (!covered && life.kind !== 'gone') taken.push(visual.position);
      actor.placed = { state: partner, visual, life, covered };
    }
  }

  private move(
    actor: PartnerActor,
    facts: PlayerMotionFacts,
    clock: PlayerMotionClock | undefined,
    tickProgress: number,
  ): PlayerVisualState {
    if (!clock) {
      actor.motion = null;
      return recordedPlayerVisual(facts, tickProgress);
    }
    actor.motion ??= new PlayerMotion(facts, clock.currentTick);
    const movementBlock = actor.body.controller?.getPrimaryAnimMovementBlock() ?? NO_MOVEMENT_BLOCK;
    return actor.motion.advance(clock, facts, movementBlock).visual;
  }

  /**
   * Takes a live frame's player events not seen before, after `place`. `assets` is null in the 2D view,
   * which loads no bodies.
   */
  observeLive(events: readonly GameEvent[], assets: PlayerBodyAssets | null): void {
    this.replay = null;
    if (!assets) return;
    this.dress(assets);
    for (const { body, clips } of this.actors.values()) {
      clips.read(events, body.controller, assets.animationSystem);
      clips.flush(body.controller, assets.animationSystem);
    }
  }

  /** Takes a history frame, after `place`; `timeline` is the replay index's. */
  observeReplay(timeline: PartnerTimeline, throughFrameIndex: number, assets: PlayerBodyAssets | null): void {
    this.replay = { timeline, throughFrameIndex };
    if (assets) this.dress(assets);
  }

  /** Before the frame's events, so a swing on the tick of a swap plays on the new gear. */
  private dress(assets: PlayerBodyAssets): void {
    for (const { body, placed } of this.actors.values())
      if (placed) body.requestGear(assets, DEFAULT_MALE_APPEARANCE, placed.state.equipment);
  }

  private createActor(id: ActorId): PartnerActor {
    const graphicId = `player-graphic-${id}`;
    return {
      body: new OwnedPlayerBody({
        meshIdPrefix: `partner-player-${id}`,
        createMesh: () => new PartnerMesh(),
        wearsGearAtOnce: true,
      }),
      clips: new PlayerEventClips(id),
      motion: null,
      graphicId,
      graphic: new PlayerGraphicController(graphicId),
      placed: null,
    };
  }

  private release(actor: PartnerActor): void {
    actor.body.drop();
    this.dropGraphic(actor);
  }

  private dropGraphic({ graphic, graphicId }: PartnerActor): void {
    graphic.dispose();
    this.renderer.despawn(graphicId);
  }

  /** Hands a partner's graphic to it; false when it already had it, or there is no such partner. */
  consumeGraphic(actorId: ActorId, graphic: PlayerGraphicDescriptor): boolean {
    return this.actors.get(actorId)?.graphic.consumeDescriptor(graphic) ?? false;
  }

  /** A partner's drawn south-west position, or null when `actorId` is not a partner. */
  readonly position = (actorId: ActorId): ProjectileAimPosition | null =>
    this.actors.get(actorId)?.placed?.visual.position ?? null;

  /** Where a graphic rides a partner: its drawn tile's center on the ground, turned with it; null while its body is not drawn. */
  attachment(actorId: ActorId): SpotAnimTransform | null {
    const placed = this.actors.get(actorId)?.placed;
    if (!placed || placed.covered || placed.life.kind === 'gone') return null;
    const x = placed.visual.position[0] + 0.5;
    const y = placed.visual.position[1] + 0.5;
    return { position: [x, y, this.groundZ(x, y)], yaw2048: placed.visual.facingAngle };
  }

  /** The partners still drawn, in slot order. */
  *drawn(): IterableIterator<PlacedPartner> {
    for (const { placed } of this.actors.values()) if (placed && placed.life.kind !== 'gone') yield placed;
  }

  /**
   * What `FrameSoundTracker` hears of the partners: `effects` with each partner's own graphic marked as
   * another player's, then every attack or cast clip playing. Their other clips (walking, eating, flinching)
   * stay silent. Reads the posed bodies and changes nothing; without partners it returns `effects`.
   */
  frameSoundStates(effects: ActorFrameState[], animationSystem: AnimationSystem | null): ActorFrameState[] {
    if (this.isEmpty) return effects;
    const states = [...effects];
    for (const [actorId, { graphicId, placed, body }] of this.actors) {
      if (!placed) continue;
      const { visual, life } = placed;
      const heard = {
        position: [visual.position[0] + 0.5, visual.position[1] + 0.5] as const,
        otherPlayer: true as const,
      };
      // `SpotAnimRenderer.getFrameStates` names an effect's state by its instance id.
      const graphic = states.findIndex((state) => state.actorId === `spotanim:${graphicId}`);
      if (graphic >= 0) states[graphic] = { ...states[graphic], ...heard };
      const clip = life.kind === 'standing' && body.controller?.isPlayingAttack() && body.controller.getFrameState();
      if (!clip || !animationSystem) continue;
      states.push({
        actorId,
        seqId: clip.seqId,
        currentFrame: clip.currentFrameIndex,
        seqType: animationSystem.loadSeqType(clip.seqId) ?? null,
        ...heard,
      });
    }
    return states;
  }

  /** The recorded clip a partner shows, or its death; undefined live, where its body plays on by itself. */
  private recordedClip(actorId: ActorId, life: PartnerLife): PlayerBodyPose['primary'] {
    if (life.kind === 'dying') return () => life.clip;
    if (!this.replay) return undefined;
    const { timeline, throughFrameIndex } = this.replay;
    const destination = { cycle: this.cycle, throughFrameIndex };
    return (system) => timeline.primary(actorId, destination, system, (cue) => resolvePlayerPrimary(system, cue));
  }

  /** Queues each body in 3D. One whose first model is still loading shows only its name. */
  buildBodies(queue: RenderQueue, input: PartnerBodiesInput): void {
    for (const [actorId, { body, placed }] of this.actors) {
      if (!placed || placed.life.kind === 'gone') continue;
      const { visual, life } = placed;
      const posed = body.pose({
        time: this.cycle / CLIENT_CYCLES_PER_TICK,
        visual,
        primary: this.recordedClip(actorId, life),
        deltaMs: input.deltaMs,
        speedMultiplier: input.speedMultiplier,
        animationSmoothing: input.animationSmoothing,
        groundZ: this.groundZ,
        sorterCamera: input.sorterCamera,
      });
      // A covered one is posed all the same, so its clips have moved on when it steps out.
      if (posed && !input.hidden && !placed.covered)
        queue.commands.push(...posed.mesh.commands(actorId, posed.meshId, posed.modelMatrix, input.zIndex));
    }
  }

  /** Each partner's name at its feet in 3D, in the tile marker labels' style. */
  buildLabels3D(queue: RenderQueue, projection: Projection2D, color: ColorRGBA): void {
    const place = labelStacker();
    for (const { state, visual } of this.drawn()) {
      const x = visual.position[0] + 0.5;
      const y = visual.position[1] + 0.5;
      const screen = projection.tileToScreen({ x, y, level: this.groundZ(x, y) });
      if (!screen) continue;
      const at = place(screen, state.label);
      queue.tileMarkerLabels ??= [];
      queue.tileMarkerLabels.push({
        screenX: at.x,
        screenY: at.y,
        text: state.label,
        color: rgbaToCSS(color),
        key: `${state.id}-label`,
      });
    }
  }

  /**
   * Each partner in the 2D view: a dot like the user's with its name under it. It is wider and drawn
   * below the user's, so its rim still shows when they share a tile. `shown` leaves out either part.
   */
  buildMarkers2D(
    queue: RenderQueue,
    projection: Projection2D,
    tileSizeAt: (tile: PartnerState['position']) => number,
    color: ColorRGBA,
    border: ColorRGBA,
    zIndex: number,
    shown: { readonly dots: boolean; readonly names: boolean },
  ): void {
    const place = labelStacker();
    for (const { state, visual } of this.drawn()) {
      const center = projection.tileToScreen({ x: visual.position[0], y: visual.position[1] });
      if (!center) continue;
      const tileSize = tileSizeAt(state.position);
      const radiusPx = Math.max(6, tileSize * 0.45);
      if (shown.dots)
        queue.commands.push({
          kind: 'circle2d',
          center,
          radiusPx,
          fill: color,
          stroke: { color: border, widthPx: Math.max(1, tileSize * 0.07) },
          zIndex,
        });
      if (shown.names)
        queue.commands.push(
          nameLabel2D(
            place(vec2(center.x, center.y + radiusPx + LABEL_LINE_PX), state.label),
            state.label,
            color,
            zIndex,
          ),
        );
    }
  }

  /** Plays each partner's graphic on it, as `PlayerGraphicController` does the user's. */
  updateGraphics(input: PartnerGraphicsInput): void {
    for (const actor of this.actors.values()) {
      const { placed, graphic, body } = actor;
      if (!placed || placed.life.kind === 'gone') {
        this.dropGraphic(actor);
        continue;
      }
      graphic.update(this.renderer, {
        ...input,
        playerVisualPosition: placed.visual.position,
        facingAngle: placed.visual.facingAngle,
        playerModelLift: body.lift,
        // Events hand a graphic over once, so a covered one plays on undrawn and shows again when it steps out.
        hidden: placed.covered,
      });
    }
  }

  /** Drops the clips and graphics a jump in the timeline leaves behind; where each one is drawn stands. */
  reset(): void {
    this.replay = null;
    for (const actor of this.actors.values()) {
      actor.body.reset();
      actor.clips.reset();
      this.dropGraphic(actor);
    }
  }

  dispose(): void {
    this.reset();
    for (const actor of this.actors.values()) this.release(actor);
    this.actors.clear();
  }
}

/** Places labels one line lower for each earlier one they would cover, so partners on one tile stack. */
function labelStacker(): (at: Vec2, label: string) => Vec2 {
  const placed: { readonly x: number; readonly y: number; readonly half: number }[] = [];
  return (at, label) => {
    const half = (label.length * NAME_LABEL_CHARACTER_PX) / 2;
    let { y } = at;
    while (
      placed.some((other) => Math.abs(other.x - at.x) < other.half + half && Math.abs(other.y - y) < LABEL_LINE_PX)
    )
      y += LABEL_LINE_PX;
    placed.push({ x: at.x, y, half });
    return vec2(at.x, y);
  };
}
