import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {CoastalAudioEngine} from '../audio/CoastalAudioEngine';
import {BUILT_IN_PRESETS, cloneMix} from '../data/presets';

interface ParamCall {
  method: string;
  args: number[];
}

class MockAudioParam {
  public value = 0;
  public calls: ParamCall[] = [];

  setValueAtTime(v: number, t: number) {
    this.value = v;
    this.calls.push({method: 'setValueAtTime', args: [v, t]});
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.value = v;
    this.calls.push({method: 'linearRampToValueAtTime', args: [v, t]});
  }
  exponentialRampToValueAtTime(v: number, t: number) {
    this.value = v;
    this.calls.push({method: 'exponentialRampToValueAtTime', args: [v, t]});
  }
  setTargetAtTime(v: number, t: number, tau: number) {
    this.value = v;
    this.calls.push({method: 'setTargetAtTime', args: [v, t, tau]});
  }
  cancelScheduledValues(t: number) {
    this.calls.push({method: 'cancelScheduledValues', args: [t]});
  }
}

class MockAudioNode {
  connect = vi.fn(() => this);
  disconnect = vi.fn();
}

class MockGainNode extends MockAudioNode {
  gain = new MockAudioParam();
}

class MockBiquadFilterNode extends MockAudioNode {
  type = 'lowpass';
  frequency = new MockAudioParam();
  Q = new MockAudioParam();
  gain = new MockAudioParam();
}

class MockStereoPannerNode extends MockAudioNode {
  pan = new MockAudioParam();
}

class MockDynamicsCompressorNode extends MockAudioNode {
  threshold = new MockAudioParam();
  knee = new MockAudioParam();
  ratio = new MockAudioParam();
  attack = new MockAudioParam();
  release = new MockAudioParam();
}

class MockConvolverNode extends MockAudioNode {
  buffer: unknown = null;
}

class MockBufferSourceNode extends MockAudioNode {
  buffer: unknown = null;
  loop = false;
  playbackRate = new MockAudioParam();
  start = vi.fn();
  stop = vi.fn();
}

class MockAudioBuffer {
  public duration: number;
  private channels: Float32Array[];

  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.duration = length / sampleRate;
    this.channels = Array.from({length: numberOfChannels}, () => new Float32Array(length));
  }

  getChannelData(ch: number): Float32Array {
    return this.channels[ch];
  }
}

class MockAudioWorkletNode extends MockAudioNode {
  public name: string;
  public parameters = new Map<string, MockAudioParam>();
  public port = {
    postMessage: vi.fn(),
  };

  constructor(_ctx: unknown, name: string) {
    super();
    this.name = name;
    const paramNames =
      name === 'littoral-liquid-processor'
        ? [
            'foamEnabled',
            'foamDensity',
            'foamCrack',
            'foamBrightness',
            'rainEnabled',
            'rainVariant',
            'rainDensity',
            'rainBrightness',
            'rainDropRate',
            'rainDropIntensity',
            'waveBubbleRate',
            'waveIntensity',
            'puddleRate',
            'puddleDropRate',
            'puddleVariant',
            'puddleIntensity',
          ]
        : [
            'windEnabled',
            'windSpeed',
            'windVariant',
            'windGustiness',
            'windSwellMod',
            'gravelEnabled',
            'gravelIntensity',
            'gravelVariant',
            'gravelWaveEnergy',
            'gravelBackwash',
            'bellEnabled',
            'bellStrikeRate',
            'bellIntensity',
            'bellWavePhase',
            'bellWaveEnergy',
            'birdsEnabled',
          ];

    for (const p of paramNames) {
      this.parameters.set(p, new MockAudioParam());
    }
    createdWorklets.push(this);
  }
}

let createdWorklets: MockAudioWorkletNode[] = [];
let createdContexts: MockAudioContext[] = [];
let suspendResumeGate: (() => void) | null = null;

class MockAudioContext {
  public sampleRate = 48000;
  public currentTime = 1.0;
  public state: 'suspended' | 'running' | 'closed' = 'suspended';
  public destination = new MockAudioNode();
  public gains: MockGainNode[] = [];
  public sources: MockBufferSourceNode[] = [];
  public audioWorklet = {
    addModule: vi.fn(async () => {
      if (suspendResumeGate) {
        await new Promise<void>((resolve) => {
          const prev = suspendResumeGate;
          suspendResumeGate = () => {
            prev?.();
            resolve();
          };
        });
      }
    }),
  };

  constructor() {
    createdContexts.push(this);
  }

  resume = vi.fn(async () => {
    this.state = 'running';
  });
  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });
  close = vi.fn(async () => {
    this.state = 'closed';
  });

  createGain() {
    const g = new MockGainNode();
    this.gains.push(g);
    return g;
  }
  createBiquadFilter() {
    return new MockBiquadFilterNode();
  }
  createStereoPanner() {
    return new MockStereoPannerNode();
  }
  createDynamicsCompressor() {
    return new MockDynamicsCompressorNode();
  }
  createConvolver() {
    return new MockConvolverNode();
  }
  createBufferSource() {
    const s = new MockBufferSourceNode();
    this.sources.push(s);
    return s;
  }
  createBuffer(channels: number, length: number, sr: number) {
    return new MockAudioBuffer(channels, length, sr);
  }
}

describe('CoastalAudioEngine lifecycle and DSP control invariants', () => {
  const originalWindow = globalThis.window;
  const originalAudioWorkletNode = globalThis.AudioWorkletNode;

  beforeEach(() => {
    createdWorklets = [];
    createdContexts = [];
    suspendResumeGate = null;

    globalThis.window = {
      AudioContext: MockAudioContext,
      setInterval: vi.fn(() => 42),
      clearInterval: vi.fn(),
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    } as unknown as Window & typeof globalThis;
    (globalThis as unknown as {AudioWorkletNode: unknown}).AudioWorkletNode = MockAudioWorkletNode;
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      globalThis.window = originalWindow;
    }
    if (originalAudioWorkletNode === undefined) {
      Reflect.deleteProperty(globalThis, 'AudioWorkletNode');
    } else {
      (globalThis as unknown as {AudioWorkletNode: unknown}).AudioWorkletNode =
        originalAudioWorkletNode;
    }
  });

  it('starts cleanly, deduplicates stepped AudioWorklet params, and handles master volume + ducking', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    const engine = new CoastalAudioEngine(mix);

    const started = await engine.start();
    expect(started).toBe(true);
    expect(engine.getIsRunning()).toBe(true);
    expect(createdContexts).toHaveLength(1);
    expect(createdWorklets).toHaveLength(2);

    const ctx = createdContexts[0];
    // Graph order in buildGraph(): gains[0]=duckGain, gains[1]=fadeGain, gains[2]=masterGain
    const duckGain = ctx.gains[0];
    const masterGain = ctx.gains[2];

    // Changing master volume cancels any active start() linearRamp before smoothing
    engine.setMasterVolume(0.55);
    const masterMethods = masterGain.gain.calls.map((c) => c.method);
    const lastCancelIdx = masterMethods.lastIndexOf('cancelScheduledValues');
    const lastTargetIdx = masterMethods.lastIndexOf('setTargetAtTime');
    expect(lastCancelIdx).toBeGreaterThan(-1);
    expect(lastTargetIdx).toBeGreaterThan(lastCancelIdx);
    expect(masterGain.gain.value).toBeCloseTo(0.55, 4);

    // Audio focus ducking clamps and targets duckGain
    engine.setAudioFocusDuck(0.22);
    expect(duckGain.gain.value).toBeCloseTo(0.22, 4);
    engine.setAudioFocusDuck(0); // Clamps to 0.1 floor
    expect(duckGain.gain.value).toBeCloseTo(0.1, 4);

    // Repeated setMix with identical variant/enabled states does not re-emit stepped writes
    const liquid = createdWorklets.find((w) => w.name === 'littoral-liquid-processor')!;
    const rainVariantParam = liquid.parameters.get('rainVariant')!;
    const callsBefore = rainVariantParam.calls.length;
    engine.setMix(cloneMix(mix), 0.12);
    engine.setMix(cloneMix(mix), 0.12);
    expect(rainVariantParam.calls.length).toBe(callsBefore);

    // Changing variant writes exactly once
    const updated = cloneMix(mix);
    updated.rain.variant = 'c';
    engine.setMix(updated, 0.12);
    expect(rainVariantParam.calls.length).toBe(callsBefore + 1);

    // Pause posts clearQueue to actorsWorklet and suspends context
    const actors = createdWorklets.find((w) => w.name === 'littoral-actors-processor')!;
    await engine.pause();
    expect(engine.getIsRunning()).toBe(false);
    expect(actors.port.postMessage).toHaveBeenCalledWith({type: 'clearQueue'});
    expect(ctx.suspend).toHaveBeenCalled();

    // Dispose stops looping sources and closes context cleanly
    engine.dispose();
    expect(ctx.close).toHaveBeenCalled();
    expect(ctx.sources.length).toBeGreaterThan(0);
    for (const src of ctx.sources) {
      expect(src.stop).toHaveBeenCalled();
    }
  });

  it('aborts startup cleanly and returns false when pause() interrupts start()', async () => {
    const engine = new CoastalAudioEngine(cloneMix(BUILT_IN_PRESETS[0].layers));
    suspendResumeGate = () => undefined;

    const startPromise = engine.start();
    const pausePromise = engine.pause();

    // Release worklet addModule gate after pause() has already cleared wantRunning
    suspendResumeGate();

    const [started] = await Promise.all([startPromise, pausePromise]);
    expect(started).toBe(false);
    expect(engine.getIsRunning()).toBe(false);
    expect(createdContexts[0].suspend).toHaveBeenCalled();
  });
});
