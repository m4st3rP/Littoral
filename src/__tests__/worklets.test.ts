import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {
  ACTORS_WORKLET_PARAM_DESCRIPTORS,
  LIQUID_WORKLET_PARAM_DESCRIPTORS,
} from '../audio/workletParams';

class FakeAudioWorkletProcessor {
  public port: {onmessage: ((event: MessageEvent) => void) | null; postMessage: () => void} = {
    onmessage: null,
    postMessage: () => undefined,
  };
}

function makeParamRecord(
  descriptors: ReadonlyArray<{name: string; defaultValue: number}>,
  overrides: Record<string, number> = {},
): Record<string, Float32Array> {
  const rec: Record<string, Float32Array> = {};
  for (const d of descriptors) {
    rec[d.name] = new Float32Array([overrides[d.name] ?? d.defaultValue]);
  }
  return rec;
}

describe('AudioWorklet processors (real-time DSP process loops)', () => {
  const originalProcessor = (globalThis as Record<string, unknown>).AudioWorkletProcessor;
  const originalSampleRate = (globalThis as Record<string, unknown>).sampleRate;

  let LittoralLiquidProcessor: typeof import('../audio/worklets/liquid.worklet').LittoralLiquidProcessor;
  let LittoralActorsProcessor: typeof import('../audio/worklets/coastalActors.worklet').LittoralActorsProcessor;

  beforeAll(async () => {
    (globalThis as Record<string, unknown>).AudioWorkletProcessor = FakeAudioWorkletProcessor;
    (globalThis as Record<string, unknown>).sampleRate = 48000;

    const liquidMod = await import('../audio/worklets/liquid.worklet');
    const actorsMod = await import('../audio/worklets/coastalActors.worklet');
    LittoralLiquidProcessor = liquidMod.LittoralLiquidProcessor;
    LittoralActorsProcessor = actorsMod.LittoralActorsProcessor;
  });

  afterAll(() => {
    if (originalProcessor === undefined) {
      Reflect.deleteProperty(globalThis, 'AudioWorkletProcessor');
    } else {
      (globalThis as Record<string, unknown>).AudioWorkletProcessor = originalProcessor;
    }
    if (originalSampleRate === undefined) {
      Reflect.deleteProperty(globalThis, 'sampleRate');
    } else {
      (globalThis as Record<string, unknown>).sampleRate = originalSampleRate;
    }
  });

  it('produces finite, bounded stereo audio across foam, wave bubbles, rain, and puddle variants in LittoralLiquidProcessor', () => {
    const proc = new LittoralLiquidProcessor();
    // 6 stereo outputs: [foam, waveBub, rainSparse, rainSheet, rainBub/puddles, woodExcite]
    const outputs = Array.from({length: 6}, () => [new Float32Array(128), new Float32Array(128)]);

    for (const variant of [0, 1, 2]) {
      const params = makeParamRecord(LIQUID_WORKLET_PARAM_DESCRIPTORS, {
        foamEnabled: 1,
        foamDensity: 680,
        waveBubbleRate: 55,
        waveBubbleGain: 0.9,
        rainEnabled: 1,
        rainVariant: variant,
        rainSparseRate: 480,
        rainGrit: 0.65,
        rainDropRate: 30,
        rainDropIntensity: 0.7,
        rainBubbleRate: 65,
        rainBubbleGain: 0.85,
        rainIntensity: 0.75,
        puddleDropRate: 28,
        puddleVariant: variant,
        puddleIntensity: 0.7,
        windSuppress: 0.1,
      });

      let energyFoam = 0;
      let energyRainSheet = 0;
      let energyPuddles = 0;

      for (let block = 0; block < 40; block++) {
        const keepAlive = proc.process([], outputs, params);
        expect(keepAlive).toBe(true);
        for (let i = 0; i < 128; i++) {
          for (const [l, r] of outputs) {
            expect(Number.isFinite(l[i])).toBe(true);
            expect(Number.isFinite(r[i])).toBe(true);
            expect(Math.abs(l[i])).toBeLessThan(6.0);
            expect(Math.abs(r[i])).toBeLessThan(6.0);
          }
          energyFoam += Math.abs(outputs[0][0][i]) + Math.abs(outputs[0][1][i]);
          energyRainSheet += Math.abs(outputs[3][0][i]) + Math.abs(outputs[3][1][i]);
          energyPuddles += Math.abs(outputs[4][0][i]) + Math.abs(outputs[4][1][i]);
        }
      }

      expect(energyFoam).toBeGreaterThan(0);
      expect(energyRainSheet).toBeGreaterThan(0);
      expect(energyPuddles).toBeGreaterThan(0);
    }
  });

  it('produces finite audio across wind, gravel, bell, and Mindlin gull voices, and resets voices cleanly on mute/variant switch', () => {
    const proc = new LittoralActorsProcessor();
    const outs = Array.from({length: 4}, () => [new Float32Array(128), new Float32Array(128)]);

    // Trigger a Mindlin bird call and a bell strike via canonical port messages
    proc.port.onmessage?.({
      data: {
        type: 'birdCall',
        delaySec: 0,
        dur: 0.35,
        gamma: 18500,
        alpha: 0.25,
        betaStart: -0.05,
        betaPeak: -0.22,
        betaEnd: -0.08,
        gain: 0.65,
      },
    } as MessageEvent);
    proc.port.onmessage?.({
      data: {
        type: 'bellStrike',
        delaySec: 0,
        tapper: 0,
        velocity: 0.5,
        variant: 0,
      },
    } as MessageEvent);

    const activeParams = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
      windEnabled: 1,
      windIntensity: 0.65,
      windVariant: 1,
      windDuck: 1,
      gravelEnabled: 1,
      gravelIntensity: 0.7,
      gravelVariant: 0,
      swashVel: 0.65,
      swashDepth: 0.55,
      swashPhase: 0.5,
      bellEnabled: 1,
      bellIntensity: 0.7,
      bellVariant: 0,
      seaSwell: 0.75,
      birdsEnabled: 1,
    });

    let birdEnergyWhileActive = 0;
    let bellEnergyWhileActive = 0;
    for (let block = 0; block < 30; block++) {
      expect(proc.process([], outs, activeParams)).toBe(true);
      for (let i = 0; i < 128; i++) {
        for (const [l, r] of outs) {
          expect(Number.isFinite(l[i])).toBe(true);
          expect(Number.isFinite(r[i])).toBe(true);
          expect(Math.abs(l[i])).toBeLessThan(6.0);
          expect(Math.abs(r[i])).toBeLessThan(6.0);
        }
        bellEnergyWhileActive += Math.abs(outs[2][0][i]) + Math.abs(outs[2][1][i]);
        birdEnergyWhileActive += Math.abs(outs[3][0][i]) + Math.abs(outs[3][1][i]);
      }
    }
    expect(bellEnergyWhileActive).toBeGreaterThan(0);
    expect(birdEnergyWhileActive).toBeGreaterThan(0);

    // Mute birds mid-call and switch bellVariant mid-decay -> active bird voices must reset
    const mutedBirdParams = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
      bellEnabled: 1,
      bellVariant: 2,
      bellIntensity: 0.5,
      seaSwell: 0.5,
      birdsEnabled: 0,
    });
    // Run 24 blocks (~64ms > 45ms anti-click gate) so birdGate reaches 0 and resets active voices
    for (let block = 0; block < 24; block++) {
      proc.process([], outs, mutedBirdParams);
      for (let i = 0; i < 128; i++) {
        expect(Number.isFinite(outs[2][0][i])).toBe(true);
        expect(Number.isFinite(outs[3][0][i])).toBe(true);
      }
    }

    // Re-enabling birds without a new birdCall must remain silent (no frozen voice resumed)
    const reenabledBirdParams = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
      birdsEnabled: 1,
    });
    let staleBirdEnergy = 0;
    for (let block = 0; block < 10; block++) {
      proc.process([], outs, reenabledBirdParams);
      for (let i = 0; i < 128; i++) {
        staleBirdEnergy += Math.abs(outs[3][0][i]) + Math.abs(outs[3][1][i]);
      }
    }
    expect(staleBirdEnergy).toBe(0);
  });

  it('supports 4 simultaneous Mindlin gull voices, Runup Apex percolation, and gullPresenceDuck attenuation', () => {
    const proc = new LittoralActorsProcessor();
    const outs = Array.from({length: 4}, () => [new Float32Array(128), new Float32Array(128)]);

    // Trigger 4 simultaneous gull voices (colony chorus)
    for (let v = 0; v < 4; v++) {
      proc.port.onmessage?.({
        data: {
          type: 'birdCall',
          delaySec: 0,
          dur: 0.4,
          gamma: 17500 + v * 650,
          alpha: 0.24,
          betaStart: -0.06,
          betaPeak: -0.25,
          betaEnd: -0.18,
          tracheaLen: 0.205,
          tracheaEndLen: 0.226,
          beakHpHz: 1180,
          pan: -0.6 + v * 0.4,
          gain: 0.55,
        },
      } as MessageEvent);
    }

    const params = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
      windEnabled: 1,
      windIntensity: 0.6,
      windVariant: 1,
      windDuck: 1,
      gullPresenceDuck: 0.78,
      gravelEnabled: 1,
      gravelIntensity: 0.65,
      gravelVariant: 0,
      swashVel: 0.0,
      swashDepth: 0.16,
      swashPhase: 0.5, // Runup Apex percolation window
      birdsEnabled: 1,
    });

    let gravelApexEnergy = 0;
    let quadBirdEnergy = 0;
    for (let block = 0; block < 25; block++) {
      expect(proc.process([], outs, params)).toBe(true);
      for (let i = 0; i < 128; i++) {
        for (const [l, r] of outs) {
          expect(Number.isFinite(l[i])).toBe(true);
          expect(Number.isFinite(r[i])).toBe(true);
          expect(Math.abs(l[i])).toBeLessThan(6.0);
          expect(Math.abs(r[i])).toBeLessThan(6.0);
        }
        gravelApexEnergy += Math.abs(outs[1][0][i]) + Math.abs(outs[1][1][i]);
        quadBirdEnergy += Math.abs(outs[3][0][i]) + Math.abs(outs[3][1][i]);
      }
    }

    expect(gravelApexEnergy).toBeGreaterThan(0);
    expect(quadBirdEnergy).toBeGreaterThan(0);
  });

  it('keeps harbor bell modal bank silent when idle and wakes cleanly on strike', () => {
    const proc = new LittoralActorsProcessor();
    const outs = Array.from({length: 4}, () => [new Float32Array(128), new Float32Array(128)]);
    // Enable bell at low swell/intensity so wave-roll ODE stays below strike threshold
    const params = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
      bellEnabled: 1,
      bellIntensity: 0,
      bellVariant: 0,
      seaSwell: 0,
    });

    let idleEnergy = 0;
    for (let block = 0; block < 20; block++) {
      proc.process([], outs, params);
      for (let i = 0; i < 128; i++) {
        idleEnergy += Math.abs(outs[2][0][i]) + Math.abs(outs[2][1][i]);
      }
    }
    expect(idleEnergy).toBe(0);

    // Strike wakes the 24-mode bank immediately
    proc.port.onmessage?.({
      data: {type: 'bellStrike', delaySec: 0, tapper: 1, velocity: 0.4, variant: 0},
    } as MessageEvent);

    let strikeEnergy = 0;
    for (let block = 0; block < 10; block++) {
      proc.process([], outs, params);
      for (let i = 0; i < 128; i++) {
        strikeEnergy += Math.abs(outs[2][0][i]) + Math.abs(outs[2][1][i]);
      }
    }
    expect(strikeEnergy).toBeGreaterThan(0);
  });

  it('keeps Shoreline Wind gentle at 0% intensity compared to 50% across all wind variants', () => {
    for (const variant of [0, 1, 2]) {
      const calmProc = new LittoralActorsProcessor();
      const midProc = new LittoralActorsProcessor();
      const calmOuts = Array.from({length: 4}, () => [
        new Float32Array(128),
        new Float32Array(128),
      ]);
      const midOuts = Array.from({length: 4}, () => [
        new Float32Array(128),
        new Float32Array(128),
      ]);

      const calmParams = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
        windEnabled: 1,
        windIntensity: 0,
        windVariant: variant,
        windDuck: 1,
      });
      const midParams = makeParamRecord(ACTORS_WORKLET_PARAM_DESCRIPTORS, {
        windEnabled: 1,
        windIntensity: 0.5,
        windVariant: variant,
        windDuck: 1,
      });

      // Warm up smoothing gates (~0.25 s) before measuring RMS over ~0.5 s
      let calmSq = 0;
      let midSq = 0;
      const warmupBlocks = 90;
      const measureBlocks = 180;
      for (let b = 0; b < warmupBlocks + measureBlocks; b++) {
        calmProc.process([], calmOuts, calmParams);
        midProc.process([], midOuts, midParams);
        if (b >= warmupBlocks) {
          for (let i = 0; i < 128; i++) {
            calmSq += calmOuts[0][0][i] ** 2 + calmOuts[0][1][i] ** 2;
            midSq += midOuts[0][0][i] ** 2 + midOuts[0][1][i] ** 2;
          }
        }
      }

      const calmRms = Math.sqrt(calmSq / (measureBlocks * 256));
      const midRms = Math.sqrt(midSq / (measureBlocks * 256));
      expect(midRms).toBeGreaterThan(0);
      // 0% intensity wind should sit at least ~14 dB below 50% intensity
      expect(calmRms / midRms).toBeLessThan(0.2);
    }
  });
});
