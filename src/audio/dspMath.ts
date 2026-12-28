/**
 * Pure, unit-testable physical DSP helper functions shared across AudioWorklets and buffer builders.
 */

/**
 * Selfridge et al. (2016/2017) piecewise empirical Strouhal relation S(Re) = lambda + tau / sqrt(Re).
 */
export function strouhalNumber(Re: number): number {
  if (Re < 47) return 0.115;
  if (Re < 180) return 0.2684 - 1.0356 / Math.sqrt(Re);
  if (Re < 230) return 0.2437 - 0.8607 / Math.sqrt(Re);
  if (Re < 240) return 0.4291 - 3.6735 / Math.sqrt(Re);
  if (Re < 360) return 0.2492 - 0.8861 / Math.sqrt(Re);
  if (Re < 1300) return 0.2257 - 0.4402 / Math.sqrt(Re);
  if (Re < 5000) return 0.204 + 0.3364 / Math.sqrt(Re);
  if (Re < 200000) return 0.1776 + 2.2023 / Math.sqrt(Re);
  if (Re < 1000000) return Math.min(0.45, Math.max(0.18, 0.576 - 175.956 / Math.sqrt(Re)));
  return 0.2;
}

/**
 * Sample-rate-invariant 1-pole lowpass smoothing coefficient alpha = 1 - exp(-2*pi*fc/sr).
 */
export function onePoleAlpha(cutoffHz: number, sr: number): number {
  const safeSr = Math.max(8000, sr);
  const safeFc = Math.max(1, Math.min(safeSr * 0.45, cutoffHz));
  return 1.0 - Math.exp((-2.0 * Math.PI * safeFc) / safeSr);
}

/**
 * Sample-rate-invariant per-sample exponential decay multiplier exp(-1 / (tau * sr)).
 */
export function expDecayCoeff(tauSeconds: number, sr: number): number {
  const safeSr = Math.max(8000, sr);
  const safeTau = Math.max(0.00005, tauSeconds);
  return Math.exp(-1.0 / (safeTau * safeSr));
}

/**
 * Faust pm.modeFilter float32-safe pole radius: 1 - r = 2*t/(1+t), t = tanh(u/2).
 * Guarantees strictly stable resonator decay (0 < r < 1) even at long T60 values.
 */
export function computeModePoleRadius(t60Seconds: number, sr: number, dampingMultiplier = 1): number {
  const ln1000 = 6.90775527898;
  const safeT60 = Math.max(0.05, t60Seconds);
  const safeSr = Math.max(8000, sr);
  const u = (ln1000 / (safeT60 * safeSr)) * Math.max(0.1, dampingMultiplier);
  const t = Math.tanh(u * 0.5);
  return 1.0 - (2.0 * t) / (1.0 + t);
}

/**
 * Padé (5,4) rational tanh approximation clamped to [-1, 1].
 * Strictly monotonic and odd with max absolute error < 0.002 across the real line
 * (< 0.00003 for |x| <= 2), avoiding transcendental Math.tanh in audio loops.
 */
export function fastTanh(x: number): number {
  if (x <= -4.0) return -1.0;
  if (x >= 4.0) return 1.0;
  const x2 = x * x;
  const r = (x * (945.0 + x2 * (105.0 + x2))) / (945.0 + x2 * (420.0 + 15.0 * x2));
  return r > 1.0 ? 1.0 : r < -1.0 ? -1.0 : r;
}

/**
 * Refined parabolic sine on normalized half-turn phase u in [-1, 1] (representing [-pi, pi] rad).
 * Max error ~0.0011 (~-59 dB THD), zero trig calls, ideal for short bubble/modulation oscillators.
 */
export function fastSinHalfTurn(u: number): number {
  const y = 4.0 * u * (1.0 - Math.abs(u));
  return y * (0.775 + 0.225 * Math.abs(y));
}

/**
 * Refined parabolic cosine on normalized half-turn phase u in [-1, 1] (representing [-pi, pi] rad).
 */
export function fastCosHalfTurn(u: number): number {
  let v = u + 0.5;
  if (v >= 1.0) v -= 2.0;
  return fastSinHalfTurn(v);
}

/**
 * Equal-power cosine/sine crossfade of loop boundaries to eliminate clicks in looping noise buffers.
 */
export function crossfadeLoopEdges(data: Float32Array, fadeSamples: number): void {
  const n = data.length;
  const f = Math.min(fadeSamples, Math.floor(n / 4));
  for (let i = 0; i < f; i++) {
    const t = i / f;
    const startSample = data[i];
    const endSample = data[n - f + i];
    data[i] =
      endSample * Math.cos(t * Math.PI * 0.5) + startSample * Math.sin(t * Math.PI * 0.5);
  }
}

export function createBrassCurves(curveLen = 1024): {
  brassCurve: Float32Array<ArrayBuffer>;
  hornCurve: Float32Array<ArrayBuffer>;
} {
  const brassCurve = new Float32Array(new ArrayBuffer(curveLen * 4));
  const hornCurve = new Float32Array(new ArrayBuffer(curveLen * 4));
  const dcBias = Math.tanh(2.55 * 0.14);
  for (let i = 0; i < curveLen; i++) {
    const x = (i * 2) / curveLen - 1;
    brassCurve[i] = Math.tanh(x * 2.15) * 0.92;
    hornCurve[i] = (Math.tanh(2.55 * (x + 0.14)) - dcBias) * 0.88;
  }
  return {brassCurve, hornCurve};
}

/**
 * Half-wave rectification transfer curve RN = max(x, 0) for Fineberg-Walters-Reiss
 * thunder Rumbler amplitude modulation.
 */
export function createHalfWaveRectCurve(curveLen = 1025): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(curveLen * 4));
  for (let i = 0; i < curveLen; i++) {
    const x = (i * 2) / (curveLen - 1) - 1;
    curve[i] = x > 0 ? x : 0;
  }
  return curve;
}
