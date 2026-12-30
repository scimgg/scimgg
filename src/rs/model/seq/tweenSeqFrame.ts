import { SeqFrame } from './SeqFrame';
import { SeqTransformType } from './SeqTransformType';

/** How far a pose is from its own frame toward `nextFrameId`: `interval` of `intervalCount` client cycles. */
export interface FrameTween {
  readonly nextFrameId: number;
  readonly interval: number;
  readonly intervalCount: number;
}

/**
 * Frame `frameId`, or with a `tween` the frame part of the way to its next one, which poses a model
 * like any other. A next frame that is missing, or on another base, leaves the frame as it is.
 */
export function loadTweenedFrame(
  load: (frameId: number) => SeqFrame | undefined,
  frameId: number,
  tween?: FrameTween | null,
): SeqFrame | undefined {
  const frame = load(frameId);
  const next = frame && tween ? load(tween.nextFrameId) : undefined;
  return frame && tween && next && next.base === frame.base ? tweenSeqFrame(frame, next, tween) : frame;
}

/**
 * Tweens each transform, as RuneLite's animation smoothing does (`animationSmoothing.ts` cites the
 * source): one only a single frame has goes from or to its identity, a rotation takes the short way
 * round, and transparency stays the frame's own.
 */
function tweenSeqFrame(frame: SeqFrame, next: SeqFrame, tween: FrameTween): SeqFrame {
  const { base } = frame;
  const groups: number[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const z: number[] = [];

  // Both frames list their transforms in ascending group order; `i` and `j` are the next of each.
  let i = 0;
  let j = 0;
  for (let group = 0; group < base.count; group++) {
    const type = base.types[group];
    const inFrame = frame.transformGroups[i] === group;
    const inNext = next.transformGroups[j] === group;
    if (inFrame || (inNext && type !== SeqTransformType.ALPHA)) {
      const identity = type === SeqTransformType.SCALE || type === SeqTransformType.TYPE_10 ? 128 : 0;
      groups.push(group);
      x.push(tweenValue(type, inFrame ? frame.transformX[i] : identity, inNext ? next.transformX[j] : identity, tween));
      y.push(tweenValue(type, inFrame ? frame.transformY[i] : identity, inNext ? next.transformY[j] : identity, tween));
      z.push(tweenValue(type, inFrame ? frame.transformZ[i] : identity, inNext ? next.transformZ[j] : identity, tween));
    } else if (
      type === SeqTransformType.ORIGIN &&
      (frame.resetOriginGroups.includes(group) || next.resetOriginGroups.includes(group))
    ) {
      // An origin a later transform implies, spelled out. Others (alpha) can come before that transform.
      groups.push(group);
      x.push(0);
      y.push(0);
      z.push(0);
    }
    if (inFrame) i++;
    if (inNext) j++;
  }

  const noImplicitOrigins = groups.map(() => -1);
  return new SeqFrame(0, base, groups.length, groups, x, y, z, noImplicitOrigins, frame.hasAlphaTransform);
}

function tweenValue(type: SeqTransformType, from: number, to: number, { interval, intervalCount }: FrameTween): number {
  if (type === SeqTransformType.ALPHA) return from;
  // 256 units to a turn: the signed low byte is the short way round.
  const delta = type === SeqTransformType.ROTATE ? ((to - from) << 24) >> 24 : to - from;
  return from + Math.trunc((delta * interval) / intervalCount);
}
