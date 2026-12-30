import { type Breakpoint, type Filter, type Modulator, Shape, type SoundPatch, type Tone } from './patch';

/**
 * Renders a decoded sound-effect patch to mono PCM. The model and the evidence behind each
 * constant are in docs/architecture/audio-synth.md.
 */

export interface PcmBuffer {
  readonly samples: Float32Array<ArrayBuffer>;
  readonly sampleRate: number;
}

export const SYNTH_SAMPLE_RATE = 22_050;

/** Breakpoint positions and levels are fractions of this. */
const UNIT = 65_536;
/** Phase increments are whole 1/32768ths of a cycle per sample, truncated toward zero. */
const PHASE_STEPS = 32_768;
/** Noise holds a random +-1 for this many holds per oscillator cycle. */
const NOISE_HOLDS_PER_CYCLE = 12.5;
const NOISE_TABLE_SIZE = 4096;
const STEPS_PER_HZ = PHASE_STEPS / SYNTH_SAMPLE_RATE;

const FILTER_BASE_HZ = 32.703;
const FILTER_CODES_PER_OCTAVE = 8192;
/** A stage's radius is 1 - 10^(-code / this). */
const FILTER_RADIUS_CODES_PER_DECADE = 13_107;
const FILTER_GAIN_DB_PER_CODE = 0.003;
/** Morphing filters refresh their coefficients this often (samples). */
const FILTER_BLOCK = 32;
const MAX_FILTER_ORDER = 8;
/** Filter history ring size: a power of two above MAX_FILTER_ORDER. */
const FILTER_HISTORY = 16;
/** Echo feedback above 100% grows without bound; values are held here until the final clip. */
const MAX_INTERNAL_LEVEL = 1e4;

const SINE = (() => {
  const table = new Float64Array(PHASE_STEPS);
  for (let i = 0; i < PHASE_STEPS; i++) table[i] = Math.sin((2 * Math.PI * i) / PHASE_STEPS);
  return table;
})();

/** A fixed xorshift sequence, so every render of a patch is identical. */
const NOISE = (() => {
  const table = new Float32Array(NOISE_TABLE_SIZE);
  let s = 0x5eed1234;
  for (let i = 0; i < table.length; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    table[i] = s & 1 ? 1 : -1;
  }
  return table;
})();

/** Sample `i` of `n` as a curve position, 0..UNIT. */
function curvePosition(i: number, n: number): number {
  return (i / n) * UNIT;
}

/**
 * The first sample in [from, to] whose curve position (of `n` samples) is at least `position`,
 * or above it if `strict`; `to` when none is. Positions never decrease along the samples.
 */
function firstSampleAt(position: number, from: number, to: number, n: number, strict: boolean): number {
  const reached = (i: number) => (strict ? curvePosition(i, n) > position : curvePosition(i, n) >= position);
  let i = Math.min(to, Math.max(from, Math.ceil((position * n) / UNIT)));
  while (i > from && reached(i - 1)) i--;
  while (i < to && !reached(i)) i++;
  return i;
}

/**
 * Writes `base + span * level` for samples [0, n), where `level` (0..1) is linear between
 * breakpoints and held beyond the ends. Runs of one value (held, or between equal levels) are
 * filled whole; the per-sample formula gives exactly that value there.
 */
function fillCurve(out: Float64Array, n: number, points: readonly Breakpoint[], base: number, span: number): void {
  if (points.length === 0) {
    out.fill(base + span * 0, 0, n);
    return;
  }
  const last = points.length - 1;
  let k = 0;
  let i = 0;
  while (i < n) {
    const pos = curvePosition(i, n);
    while (k < last && points[k + 1].position <= pos) k++;
    const a = points[k];
    const held = base + span * (a.level / UNIT);
    if (k === last) {
      out.fill(held, i, n);
      return;
    }
    const b = points[k + 1];
    // Within this run, samples at or before `a` hold its level; the rest interpolate towards `b`.
    const end = firstSampleAt(b.position, i, n, n, false);
    const ramp = firstSampleAt(a.position, i, end, n, true);
    out.fill(held, i, ramp);
    if (a.level === b.level) {
      out.fill(held, ramp, end);
    } else {
      const rise = b.level - a.level;
      const width = b.position - a.position;
      for (let j = ramp; j < end; j++) {
        out[j] = base + span * ((a.level + (rise * (curvePosition(j, n) - a.position)) / width) / UNIT);
      }
    }
    i = end;
  }
}

/** Phase increment for `hz`, in 1/32768 cycles per sample. */
function phaseStep(hz: number): number {
  return Math.trunc(hz * STEPS_PER_HZ);
}

/** One sample of `shape` at an accumulated phase (1/32768 cycles, unwrapped). */
function wave(shape: number, phase: number): number {
  const p = phase & (PHASE_STEPS - 1);
  switch (shape) {
    case Shape.Square:
      return p < PHASE_STEPS / 2 ? 1 : -1;
    case Shape.Sine:
      return SINE[p];
    case Shape.Saw:
      return (2 * p) / PHASE_STEPS - 1;
    case Shape.Noise:
      return NOISE[Math.floor((phase * NOISE_HOLDS_PER_CYCLE) / PHASE_STEPS) & (NOISE_TABLE_SIZE - 1)];
    default:
      return 0;
  }
}

function msToSamples(ms: number): number {
  return Math.round((ms * SYNTH_SAMPLE_RATE) / 1000);
}

/**
 * Working arrays shared by the tones of a patch, each sized for the longest tone that uses it.
 * Once the partials are summed, `pitch` and `level` are free for the gate's runs and the filter's morph.
 */
interface Scratch {
  readonly out: Float64Array;
  readonly pitch: Float64Array;
  readonly level: Float64Array;
  /** A vibrato's or tremolo's rate and depth curves. */
  readonly rate: Float64Array;
  readonly depth: Float64Array;
}

/** Whether a tone renders anything but silence. */
function isSounding(tone: Tone): boolean {
  return msToSamples(tone.durationMs) > 0 && tone.pitch.shape !== Shape.Off && tone.partials.length > 0;
}

function scratchFor(patch: SoundPatch): Scratch {
  let longest = 0;
  let longestModulated = 0;
  for (const tone of patch.tones) {
    if (!tone || !isSounding(tone)) continue;
    const n = msToSamples(tone.durationMs);
    longest = Math.max(longest, n);
    if (tone.vibrato || tone.tremolo) longestModulated = Math.max(longestModulated, n);
  }
  return {
    out: new Float64Array(longest),
    pitch: new Float64Array(longest),
    level: new Float64Array(longest),
    rate: new Float64Array(longestModulated),
    depth: new Float64Array(longestModulated),
  };
}

/** Per-sample LFO output, in `scratch.depth`: waveform times depth as a fraction (100% = 1). */
function sampleModulator(mod: Modulator, n: number, scratch: Scratch): Float64Array {
  const { rate, depth } = scratch;
  fillCurve(rate, n, mod.rate.points, mod.rate.min, mod.rate.max - mod.rate.min);
  fillCurve(depth, n, mod.depth.points, mod.depth.min, mod.depth.max - mod.depth.min);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    depth[i] = (wave(mod.rate.shape, phase) * depth[i]) / 100;
    phase += phaseStep(rate[i]);
  }
  return depth;
}

/** Sounding and silent runs alternate, starting sounding; both lengths use the off curve's range. */
function applyGate(out: Float64Array, n: number, gate: NonNullable<Tone['gate']>, scratch: Scratch): void {
  const span = gate.off.max - gate.off.min;
  const off = scratch.pitch;
  const on = scratch.level;
  fillCurve(off, n, gate.off.points, 0, span);
  fillCurve(on, n, gate.on.points, 0, span);
  let sounding = true;
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (count >= (sounding ? on[i] : off[i])) {
      sounding = !sounding;
      count = 0;
    }
    if (!sounding) out[i] = 0;
    count++;
  }
}

function applyEcho(out: Float64Array, n: number, delayMs: number, volume: number): void {
  const d = msToSamples(delayMs);
  if (d <= 0 || volume <= 0) return;
  const g = volume / 100;
  for (let i = d; i < n; i++) {
    const v = out[i] + out[i - d] * g;
    out[i] = v > MAX_INTERNAL_LEVEL ? MAX_INTERNAL_LEVEL : v < -MAX_INTERNAL_LEVEL ? -MAX_INTERNAL_LEVEL : v;
  }
}

/** Multiplies `poly` (powers of z^-1) of the given order by one conjugate pair; returns the new order. */
function mulStage(poly: Float64Array, order: number, frequencyCode: number, magnitudeCode: number): number {
  const hz = FILTER_BASE_HZ * 2 ** (frequencyCode / FILTER_CODES_PER_OCTAVE);
  const r = 1 - 10 ** (-magnitudeCode / FILTER_RADIUS_CODES_PER_DECADE);
  const c1 = -2 * r * Math.cos((2 * Math.PI * hz) / SYNTH_SAMPLE_RATE);
  const c2 = r * r;
  for (let k = order + 2; k >= 2; k--) poly[k] += c1 * poly[k - 1] + c2 * poly[k - 2];
  poly[1] += c1 * poly[0];
  return order + 2;
}

function stagePolynomial(poly: Float64Array, stages: Filter['zeros'], u: number): number {
  poly.fill(0);
  poly[0] = 1;
  let order = 0;
  for (const s of stages) {
    const f = s.frequency[0] + (s.frequency[1] - s.frequency[0]) * u;
    const m = s.magnitude[0] + (s.magnitude[1] - s.magnitude[0]) * u;
    order = mulStage(poly, order, f, m);
  }
  return order;
}

/** Direct-form pole-zero filter whose stages and gain morph across the tone. */
function applyFilter(out: Float64Array, n: number, filter: Filter, scratch: Scratch): void {
  let morph: Float64Array | null = null;
  if (filter.morph) {
    morph = scratch.pitch;
    fillCurve(morph, n, filter.morph, 0, 1);
  }
  const b = new Float64Array(MAX_FILTER_ORDER + 1);
  const a = new Float64Array(MAX_FILTER_ORDER + 1);
  // Recent inputs and outputs, sample i at [i % FILTER_HISTORY]; unwritten entries are the zero past.
  const xs = new Float64Array(FILTER_HISTORY);
  const ys = new Float64Array(FILTER_HISTORY);
  const mask = FILTER_HISTORY - 1;
  let nb = 0;
  let na = 0;
  let gain = 0;
  let lastU = Number.NaN;
  for (let start = 0; start < n; start += FILTER_BLOCK) {
    const end = Math.min(n, start + FILTER_BLOCK);
    const u = morph ? morph[(start + end) >> 1] : 0;
    // Coefficients depend only on u, so a block at the same morph position reuses them.
    if (u !== lastU) {
      lastU = u;
      nb = stagePolynomial(b, filter.zeros, u);
      na = stagePolynomial(a, filter.poles, u);
      const gainCode = filter.gain[0] + (filter.gain[1] - filter.gain[0]) * u;
      gain = 10 ** ((-gainCode * FILTER_GAIN_DB_PER_CODE) / 20);
    }
    for (let i = start; i < end; i++) {
      xs[i & mask] = out[i];
      let acc = 0;
      for (let k = 0; k <= nb; k++) acc += b[k] * xs[(i - k) & mask];
      acc *= gain;
      for (let k = 1; k <= na; k++) acc -= a[k] * ys[(i - k) & mask];
      ys[i & mask] = acc;
      out[i] = acc;
    }
  }
}

/** Renders one sounding tone, unpositioned, into `scratch.out`: oscillators, then gate, echo and filter. */
function renderTone(tone: Tone, n: number, scratch: Scratch): void {
  const { out, pitch, level } = scratch;
  out.fill(0, 0, n);
  // Vibrato at 100% depth swings the frequency by half the pitch envelope's range.
  const vibratoSpan = (tone.pitch.max - tone.pitch.min) / 2;
  fillCurve(pitch, n, tone.pitch.points, 0, tone.pitch.max - tone.pitch.min);
  if (tone.vibrato) {
    const vibrato = sampleModulator(tone.vibrato, n, scratch);
    for (let i = 0; i < n; i++) pitch[i] += vibrato[i] * vibratoSpan;
  }
  fillCurve(level, n, tone.volume.points, tone.volume.min, tone.volume.max - tone.volume.min);
  if (tone.tremolo) {
    const tremolo = sampleModulator(tone.tremolo, n, scratch);
    for (let i = 0; i < n; i++) level[i] *= 1 + tremolo[i];
  }
  const base = tone.pitch.min;
  for (const partial of tone.partials) {
    const ratio = 2 ** (partial.detune / 120);
    const amp = partial.volume / 100;
    const delay = msToSamples(partial.delayMs);
    let phase = 0;
    for (let i = 0; i + delay < n; i++) {
      out[i + delay] += ((level[i] * amp) / 100) * wave(tone.pitch.shape, phase);
      phase += phaseStep(base + pitch[i] * ratio);
    }
  }
  if (tone.gate) applyGate(out, n, tone.gate, scratch);
  applyEcho(out, n, tone.echo.delayMs, tone.echo.volume);
  if (tone.filter) applyFilter(out, n, tone.filter, scratch);
}

/** Samples in the rendered sound: the latest tone end. */
export function patchLength(patch: SoundPatch): number {
  let length = 0;
  for (const tone of patch.tones) {
    if (tone) length = Math.max(length, msToSamples(tone.startMs + tone.durationMs));
  }
  return length;
}

/** Mixes every tone at its start offset and hard-clips to [-1, 1]. */
export function renderPatch(patch: SoundPatch): PcmBuffer {
  const length = patchLength(patch);
  const mix = new Float64Array(length);
  const scratch = scratchFor(patch);
  for (const tone of patch.tones) {
    // Mix samples start at +0 and a sum is -0 only when both terms are, so a silent tone's zeros change nothing.
    if (!tone || !isSounding(tone)) continue;
    const n = msToSamples(tone.durationMs);
    renderTone(tone, n, scratch);
    const offset = msToSamples(tone.startMs);
    const end = Math.min(n, length - offset);
    for (let i = 0; i < end; i++) mix[offset + i] += scratch.out[i];
  }
  const samples = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const v = mix[i];
    // A NaN is silenced rather than handed to the audio graph.
    samples[i] = v >= 1 ? 1 : v <= -1 ? -1 : Number.isNaN(v) ? 0 : v;
  }
  return { samples, sampleRate: SYNTH_SAMPLE_RATE };
}
