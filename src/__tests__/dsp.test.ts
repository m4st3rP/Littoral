import {describe, expect, it} from 'vitest';
import {
  computeModePoleRadius,
  createBrassCurves,
  crossfadeLoopEdges,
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
    const sampleRates = [44100, 48000, 96000];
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
});
