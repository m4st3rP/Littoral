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
  thunderShock: AudioBuffer;
  reverbImpulse: AudioBuffer;
  brassCurve: Float32Array<ArrayBuffer>;
  hornCurve: Float32Array<ArrayBuffer>;
  halfWaveRectCurve: Float32Array<ArrayBuffer>;
}

function makeSeed(): number {
  const s = ((Math.random() * 0xffffffff) >>> 0) | 1;
  return s === 0 ? 0x9e3779b9 : s;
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
  const k0 = 0.0555179 * gScale;
  const k1 = 0.0750759 * gScale;
  const k2 = 0.153852 * gScale;
  const k3 = 0.3104856 * gScale;
  const k4 = 0.5329522 * gScale;
  const inv2p31 = 1 / 2147483648;

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = makeSeed();
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const white = (seed | 0) * inv2p31;
      b0 = p0 * b0 + white * k0;
      b1 = p1 * b1 + white * k1;
      b2 = p2 * b2 + white * k2;
      b3 = p3 * b3 + white * k3;
      b4 = p4 * b4 + white * k4;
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
  const inv2p31 = 1 / 2147483648;

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = makeSeed();
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const white = (seed | 0) * inv2p31;
      lastOut += alpha * (white - lastOut);
      const scaled = lastOut * gainComp;
      data[i] = scaled > 1 ? 1 : scaled < -1 ? -1 : scaled;
    }
    crossfadeLoopEdges(data, Math.floor(sampleRate * 0.5));
  }
  return buffer;
}

function createWhiteNoiseBuffer(ctx: AudioContext, sampleRate: number, seconds: number): AudioBuffer {
  const length = Math.floor(sampleRate * seconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const scale = 0.55 / 2147483648;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = makeSeed();
    for (let i = 0; i < length; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      data[i] = (seed | 0) * scale;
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
  const inv2p32 = 1 / 4294967296;

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = makeSeed();
    const nextU = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) * inv2p32;
    };
    let lp = 0;
    for (let grid = 0; grid + td < length; grid += td) {
      const idx = grid + Math.floor(nextU() * td);
      const sign = nextU() < 0.5 ? -1 : 1;
      const r = nextU();
      const amp = 0.16 + 0.36 * r * r;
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
  const inv2p32 = 1 / 4294967296;

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = makeSeed();
    const nextU = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) * inv2p32;
    };
    let rem = 0;
    let amp = 0;
    for (let i = 0; i < length; i++) {
      if (rem <= 0 && nextU() < prob) {
        rem = 2 + Math.floor(nextU() * 5);
        const a = nextU();
        amp = 0.25 + 0.75 * a * a;
      }
      if (rem > 0) {
        const w = nextU() * 2 - 1;
        data[i] = (w < 0 ? -1 : 1) * Math.pow(Math.abs(w), grit) * amp;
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
  const inv2p32 = 1 / 4294967296;

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let seed = makeSeed();
    const nextU = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) * inv2p32;
    };
    let cursor = Math.floor(sr * 0.008);
    while (cursor < length) {
      const t = cursor / length;
      const density = 2600 - t * 1850;
      const td = Math.max(10, Math.floor(sr / density));
      const pos = cursor + Math.floor(nextU() * td);
      const width = Math.min(td - 1, 1 + Math.floor(t * 9 + nextU() * (2 + t * 6)));
      const env = Math.pow(1 - t, 2.45) * (0.2 + 0.8 * Math.min(1, (cursor / sr) * 16));
      const sign = nextU() < 0.5 ? -1 : 1;
      const val = (sign * env * 1.15) / Math.sqrt(width);
      for (let k = 0; k < width && pos + k < length; k++) {
        data[pos + k] += val;
      }
      cursor += td;
    }

    let lp = 0;
    const invLen = 1 / length;
    const alphaSpan = lpStartAlpha - lpEndAlpha;
    for (let i = 0; i < length; i++) {
      const t = i * invLen;
      const alpha = lpEndAlpha + (1 - t) * alphaSpan;
      lp += alpha * (data[i] - lp);
      data[i] = lp * 0.85;
    }
  }
  return impulse;
}

/**
 * Physical Wright-Medendorp / Few (1969) asymmetric N-wave lightning shockwave pulse:
 * Combines a <1 ms compression shock front, linear drop into rarefaction (nominal 8.0 ms period
 * at 200 m so playbackRate = 8.0 / tauMs implements Few's r^(1/4) weak-shock broadening),
 * 102 Hz primary-clap low-end recoil, and subtle mesotortuous micro-shocklets (coherent IACC > 0.7).
 */
function createThunderShockBuffer(ctx: AudioContext, sampleRate: number): AudioBuffer {
  const duration = 0.14;
  const length = Math.floor(sampleRate * duration);
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const inv2p31 = 1 / 2147483648;
  const tau0 = 0.008; // 8.0 ms nominal 50 kJ/m N-wave period at 200 m (Few 1969)
  const frontDur = 0.00045; // 0.45 ms compression shock rise
  const shocklets = [
    {t: 0.0002, amp: 0.42, decay: 0.0022},
    {t: 0.0044, amp: 0.34, decay: 0.003},
    {t: 0.0115, amp: 0.28, decay: 0.0045},
    {t: 0.022, amp: 0.22, decay: 0.006},
    {t: 0.036, amp: 0.16, decay: 0.008},
    {t: 0.055, amp: 0.11, decay: 0.011},
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let seed = ch === 0 ? 0x51a7c3d1 : 0x89f3b217;
    const chDelay = ch === 0 ? 0 : 0.00028; // ~0.28 ms micro-offset keeps crisp IACC > 0.7
    let mean = 0;

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      const tn = t - chDelay;

      // 1. Asymmetric Wright-Medendorp / Few N-wave shock core
      let nWave = 0;
      if (tn >= 0) {
        if (tn < frontDur) {
          nWave = Math.sin((tn / frontDur) * Math.PI * 0.5);
        } else if (tn < tau0) {
          const u = (tn - frontDur) / (tau0 - frontDur);
          nWave = 1.0 - 1.72 * u; // Compression (+1.0) -> asymmetric rarefaction (-0.72)
        } else if (tn < tau0 + 0.0014) {
          const u = (tn - tau0) / 0.0014;
          nWave = -0.72 + 1.04 * u; // Trailing tail recompression shock -> +0.32
        } else {
          const td = tn - (tau0 + 0.0014);
          // Damped ~102 Hz primary clap fundamental atmospheric recoil
          nWave = 0.32 * Math.exp(-td / 0.024) * Math.cos(2 * Math.PI * 102 * td);
        }
      }

      // 2. Mesotortuous micro-shock crack bursts riding on the main shockwave
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const white = (seed | 0) * inv2p31;

      let crack = 0;
      for (let k = 0; k < shocklets.length; k++) {
        const dt = t - (shocklets[k].t + (ch === 1 ? (k % 2 === 0 ? 0.00035 : -0.0002) : 0));
        if (dt >= 0 && dt < shocklets[k].decay * 6) {
          crack += shocklets[k].amp * Math.exp(-dt / shocklets[k].decay) * white;
        }
      }

      // Smooth tail fade over last 14 ms
      const tailFade = t > duration - 0.014 ? Math.max(0, (duration - t) / 0.014) : 1.0;
      const sample = Math.tanh((nWave * 0.85 + crack * 0.72) * 1.15) * tailFade;
      data[i] = sample;
      mean += sample;
    }

    // Remove residual DC offset so sub-bass shock stays cleanly centered
    mean /= length;
    for (let i = 0; i < length; i++) {
      data[i] -= mean;
    }
  }
  return buffer;
}

export function buildAudioBuffers(ctx: AudioContext): AudioBufferBank {
  const sr = ctx.sampleRate;
  const {brassCurve, hornCurve} = createBrassCurves(1024);
  const halfWaveRectCurve = createHalfWaveRectCurve(1025);

  let cachedVelvetFoam: AudioBuffer | null = null;
  let cachedSparseRain: AudioBuffer | null = null;

  return {
    pinkA: createPinkNoiseBuffer(ctx, sr, 13.1),
    pinkB: createPinkNoiseBuffer(ctx, sr, 19.3),
    brownA: createBrownNoiseBuffer(ctx, sr, 17.7),
    brownB: createBrownNoiseBuffer(ctx, sr, 23.9),
    white: createWhiteNoiseBuffer(ctx, sr, 11.3),
    // Fallback buffers only synthesized on first access when AudioWorklet fails to load
    get velvetFoam(): AudioBuffer {
      if (!cachedVelvetFoam) {
        cachedVelvetFoam = createVelvetNoiseBuffer(ctx, 13.7, 640);
      }
      return cachedVelvetFoam;
    },
    get sparseRain(): AudioBuffer {
      if (!cachedSparseRain) {
        cachedSparseRain = createSparseGritNoiseBuffer(ctx, 14.3, 340, 0.54);
      }
      return cachedSparseRain;
    },
    thunderShock: createThunderShockBuffer(ctx, sr),
    reverbImpulse: createCoastalReverbImpulse(ctx),
    brassCurve,
    hornCurve,
    halfWaveRectCurve,
  };
}
