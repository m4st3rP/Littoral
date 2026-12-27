import {
  createBrassCurves,
  createHalfWaveRectCurve,
  crossfadeLoopEdges,
  onePoleAlpha,
} from './dspMath';

export interface AudioBufferBank {
  pinkA: AudioBuffer;
  pinkB: AudioBuffer;
  brownA: AudioBuffer;
  brownB: AudioBuffer;
  white: AudioBuffer;
  velvetFoam: AudioBuffer;
  sparseRain: AudioBuffer;
  reverbImpulse: AudioBuffer;
  brassCurve: Float32Array<ArrayBuffer>;
  hornCurve: Float32Array<ArrayBuffer>;
  halfWaveRectCurve: Float32Array<ArrayBuffer>;
}

function createPinkNoiseBuffer(ctx: AudioContext, sampleRate: number, seconds: number): AudioBuffer {
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  // Scale Kellet pole decay slightly when sampleRate differs from 44.1 kHz
  const srScale = 44100 / Math.max(8000, sampleRate);
  const p0 = Math.pow(0.99886, srScale);
  const p1 = Math.pow(0.99332, srScale);
  const p2 = Math.pow(0.969, srScale);
  const p3 = Math.pow(0.8665, srScale);
  const p4 = Math.pow(0.55, srScale);
  const gScale = Math.sqrt(srScale);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = p0 * b0 + white * 0.0555179 * gScale;
      b1 = p1 * b1 + white * 0.0750759 * gScale;
      b2 = p2 * b2 + white * 0.153852 * gScale;
      b3 = p3 * b3 + white * 0.3104856 * gScale;
      b4 = p4 * b4 + white * 0.5329522 * gScale;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
      b6 = white * 0.115926;
    }
    crossfadeLoopEdges(data, Math.floor(sampleRate * 0.4));
  }
  return buffer;
}

function createBrownNoiseBuffer(ctx: AudioContext, sampleRate: number, seconds: number): AudioBuffer {
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  // Sample-rate-invariant ~150 Hz leaky integrator matching 0.022/1.022 at 44.1 kHz
  const alpha = onePoleAlpha(154, sampleRate);
  const gainComp = 3.1 * Math.sqrt(0.0215 / Math.max(0.002, alpha));

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut += alpha * (white - lastOut);
      data[i] = Math.max(-1, Math.min(1, lastOut * gainComp));
    }
    crossfadeLoopEdges(data, Math.floor(sampleRate * 0.5));
  }
  return buffer;
}

function createWhiteNoiseBuffer(ctx: AudioContext, sampleRate: number, seconds: number): AudioBuffer {
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.55;
    }
    crossfadeLoopEdges(data, Math.floor(sampleRate * 0.25));
  }
  return buffer;
}

export function createVelvetNoiseBuffer(
  ctx: AudioContext,
  seconds: number,
  densityPps: number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  const td = Math.max(8, Math.floor(sr / Math.max(200, densityPps)));
  const lpAlpha = onePoleAlpha(10500, sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    for (let grid = 0; grid + td < length; grid += td) {
      const idx = grid + Math.floor(Math.random() * td);
      const sign = Math.random() < 0.5 ? -1 : 1;
      const amp = 0.16 + 0.36 * Math.random() * Math.random();
      data[idx] = sign * amp;
    }
    for (let i = 0; i < length; i++) {
      lp += lpAlpha * (data[i] - lp);
      data[i] = lp;
    }
    crossfadeLoopEdges(data, Math.floor(sr * 0.3));
  }
  return buffer;
}

export function createSparseGritNoiseBuffer(
  ctx: AudioContext,
  seconds: number,
  rateHz: number,
  grit = 0.54,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * seconds);
  const buffer = ctx.createBuffer(2, length, sr);
  const prob = Math.min(0.15, rateHz / sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let rem = 0;
    let amp = 0;
    for (let i = 0; i < length; i++) {
      if (rem <= 0 && Math.random() < prob) {
        rem = 2 + Math.floor(Math.random() * 5);
        const a = Math.random();
        amp = 0.25 + 0.75 * a * a;
      }
      if (rem > 0) {
        const w = Math.random() * 2 - 1;
        data[i] = Math.sign(w) * Math.pow(Math.abs(w), grit) * amp;
        rem--;
      }
    }
    crossfadeLoopEdges(data, Math.floor(sr * 0.25));
  }
  return buffer;
}

/**
 * Dark Velvet Noise (DVN) diffuse coastal reverb impulse:
 * Gradually decreases pulse density and widens impulses over decay time to produce
 * a smooth, non-metallic outdoor marine reflection tail with humid air absorption.
 */
function createCoastalReverbImpulse(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const duration = 3.6;
  const length = Math.floor(sr * duration);
  const impulse = ctx.createBuffer(2, length, sr);
  const lpStartAlpha = onePoleAlpha(2550, sr);
  const lpEndAlpha = onePoleAlpha(440, sr);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let cursor = Math.floor(sr * 0.008);
    while (cursor < length) {
      const t = cursor / length;
      const density = 2600 - t * 1850;
      const td = Math.max(10, Math.floor(sr / density));
      const pos = cursor + Math.floor(Math.random() * td);
      const width = Math.min(td - 1, 1 + Math.floor(t * 9 + Math.random() * (2 + t * 6)));
      const env = Math.pow(1 - t, 2.45) * (0.2 + 0.8 * Math.min(1, (cursor / sr) * 16));
      const sign = Math.random() < 0.5 ? -1 : 1;
      const val = (sign * env * 1.15) / Math.sqrt(width);
      for (let k = 0; k < width && pos + k < length; k++) {
        data[pos + k] += val;
      }
      cursor += td;
    }

    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const alpha = lpEndAlpha + (1 - t) * (lpStartAlpha - lpEndAlpha);
      lp += alpha * (data[i] - lp);
      data[i] = lp * 0.85;
    }
  }
  return impulse;
}

export function buildAudioBuffers(ctx: AudioContext): AudioBufferBank {
  const sr = ctx.sampleRate;
  const {brassCurve, hornCurve} = createBrassCurves(1024);
  const halfWaveRectCurve = createHalfWaveRectCurve(1024);

  return {
    pinkA: createPinkNoiseBuffer(ctx, sr, 13.1),
    pinkB: createPinkNoiseBuffer(ctx, sr, 19.3),
    brownA: createBrownNoiseBuffer(ctx, sr, 17.7),
    brownB: createBrownNoiseBuffer(ctx, sr, 23.9),
    white: createWhiteNoiseBuffer(ctx, sr, 11.3),
    velvetFoam: createVelvetNoiseBuffer(ctx, 13.7, 640),
    sparseRain: createSparseGritNoiseBuffer(ctx, 14.3, 340, 0.54),
    reverbImpulse: createCoastalReverbImpulse(ctx),
    brassCurve,
    hornCurve,
    halfWaveRectCurve,
  };
}
