import {describe, expect, it} from 'vitest';
import {
  computeModePoleRadius,
  createBrassCurves,
  createHalfWaveRectCurve,
  crossfadeLoopEdges,
  expDecayCoeff,
  fastCosHalfTurn,
  fastSinHalfTurn,
  fastTanh,
  onePoleAlpha,
  strouhalNumber,
} from '../audio/dspMath';

describe('physical DSP math helpers', () => {
  it('computes bounded positive Strouhal numbers across all Reynolds regimes', () => {
    const testRegimes = [10, 47, 100, 180, 220, 235, 300, 800, 3000, 50000, 500000, 2000000];
    for (const re of testRegimes) {
      const s = strouhalNumber(re);
      expect(Number.isFinite(s)).toBe(true);
      expect(s).toBeGreaterThan(0.1);
      expect(s).toBeLessThanOrEqual(0.45);
    }
  });

  it('guarantees strictly stable float32-safe pole radii (0 < r < 1) across T60 and sample rates', () => {
    const sampleRates = [24000, 44100, 48000, 96000];
    const t60Values = [0.05, 0.5, 4.0, 12.0, 30.0];
    for (const sr of sampleRates) {
      for (const t60 of t60Values) {
        const r = computeModePoleRadius(t60, sr, 1.0);
        const rChoked = computeModePoleRadius(t60, sr, 5.5);
        expect(r).toBeGreaterThan(0);
        expect(r).toBeLessThan(1);
        // Stronger damping (choke) pulls the pole strictly closer to the origin
        expect(rChoked).toBeLessThan(r);
        // Must survive float32 quantization without rounding up to 1.0
        expect(Math.fround(r)).toBeLessThan(1);
      }
    }
  });

  it('computes sample-rate-invariant onePoleAlpha and expDecayCoeff across 24 kHz to 96 kHz', () => {
    const sampleRates = [24000, 44100, 48000, 96000];
    const tauSec = 0.025;
    const cutoffHz = 120;

    for (const sr of sampleRates) {
      const coeff = expDecayCoeff(tauSec, sr);
      expect(coeff).toBeGreaterThan(0);
      expect(coeff).toBeLessThan(1);
      // After tauSec seconds (tauSec * sr samples), amplitude should decay to ~1/e
      const residual = Math.pow(coeff, tauSec * sr);
      expect(residual).toBeCloseTo(Math.exp(-1), 5);

      const alpha = onePoleAlpha(cutoffHz, sr);
      expect(alpha).toBeGreaterThan(0);
      expect(alpha).toBeLessThan(1);
      // Step response after 1/(2*pi*fc) seconds should reach ~1 - 1/e regardless of sr
      const steps = sr / (2 * Math.PI * cutoffHz);
      const stepResp = 1 - Math.pow(1 - alpha, steps);
      expect(stepResp).toBeCloseTo(1 - Math.exp(-1), 4);
    }

    // Degenerate/tiny inputs remain strictly bounded and finite
    expect(expDecayCoeff(0, 48000)).toBeGreaterThan(0);
    expect(expDecayCoeff(0, 48000)).toBeLessThan(1);
    expect(onePoleAlpha(0, 48000)).toBeGreaterThan(0);
    expect(onePoleAlpha(100000, 24000)).toBeLessThan(1);
  });

  it('crossfades loop edges smoothly without NaN or clipping', () => {
    const buf = new Float32Array(100);
    buf.fill(0.5, 0, 50);
    buf.fill(-0.5, 50, 100);
    crossfadeLoopEdges(buf, 20);
    // At i=0, t=0: cos(0)=1, sin(0)=0 -> equals endSample (-0.5)
    expect(buf[0]).toBeCloseTo(-0.5, 5);
    // Midpoint fades smoothly through ~0
    expect(Math.abs(buf[10])).toBeLessThan(0.15);
    for (let i = 0; i < buf.length; i++) {
      expect(Number.isFinite(buf[i])).toBe(true);
    }
  });

  it('generates bounded asymmetric hornCurve with zero DC offset at input 0', () => {
    const {brassCurve, hornCurve} = createBrassCurves(1024);
    expect(brassCurve.length).toBe(1024);
    expect(hornCurve.length).toBe(1024);

    // Index 512 maps to x = (512 * 2) / 1024 - 1 = 0
    expect(brassCurve[512]).toBeCloseTo(0, 6);
    expect(hornCurve[512]).toBeCloseTo(0, 6);

    for (let i = 0; i < 1024; i++) {
      expect(Number.isFinite(brassCurve[i])).toBe(true);
      expect(Number.isFinite(hornCurve[i])).toBe(true);
      expect(Math.abs(brassCurve[i])).toBeLessThanOrEqual(1);
      expect(Math.abs(hornCurve[i])).toBeLessThanOrEqual(1.5);
    }
    // Horn curve is intentionally asymmetric to generate even + odd brass harmonics
    expect(Math.abs(hornCurve[1023])).not.toBeCloseTo(Math.abs(hornCurve[0]), 2);
  });

  it('generates exact half-wave rectification curve RN = max(x, 0) for thunder rumbler AM', () => {
    const curve = createHalfWaveRectCurve();
    expect(curve.length).toBe(1025);
    expect(curve[0]).toBe(0);
    expect(curve[256]).toBe(0);
    expect(curve[511]).toBe(0);
    expect(curve[512]).toBe(0);
    expect(curve[768]).toBeCloseTo(0.5, 5);
    expect(curve[1024]).toBeCloseTo(1, 5);
    for (let i = 0; i < curve.length; i++) {
      expect(Number.isFinite(curve[i])).toBe(true);
      expect(curve[i]).toBeGreaterThanOrEqual(0);
      expect(curve[i]).toBeLessThanOrEqual(1);
    }
  });

  it('approximates tanh, sin, and cos accurately and monotonically within DSP tolerances', () => {
    // fastTanh: C1-continuous, odd, strictly bounded in [-1, 1], max error < 0.005
    let maxTanhErr = 0;
    let prev = -2;
    for (let i = -400; i <= 400; i++) {
      const x = i / 100;
      const approx = fastTanh(x);
      const exact = Math.tanh(x);
      expect(approx).toBeGreaterThanOrEqual(-1);
      expect(approx).toBeLessThanOrEqual(1);
      expect(approx).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = approx;
      maxTanhErr = Math.max(maxTanhErr, Math.abs(approx - exact));
    }
    expect(maxTanhErr).toBeLessThan(0.005);
    expect(fastTanh(0)).toBe(0);
    expect(fastTanh(100)).toBe(1);
    expect(fastTanh(-100)).toBe(-1);

    // fastSinHalfTurn & fastCosHalfTurn over [-1, 1] half-turns ([-pi, pi] rad): max error < 0.0012
    let maxSinErr = 0;
    let maxCosErr = 0;
    for (let i = -200; i <= 200; i++) {
      const u = i / 200;
      const rad = u * Math.PI;
      maxSinErr = Math.max(maxSinErr, Math.abs(fastSinHalfTurn(u) - Math.sin(rad)));
      maxCosErr = Math.max(maxCosErr, Math.abs(fastCosHalfTurn(u) - Math.cos(rad)));
    }
    expect(maxSinErr).toBeLessThan(0.0012);
    expect(maxCosErr).toBeLessThan(0.0012);
  });
});
