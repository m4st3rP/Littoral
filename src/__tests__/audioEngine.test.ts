import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {CoastalAudioEngine} from '../audio/CoastalAudioEngine';
import {
  ACTORS_WORKLET_PARAM_DESCRIPTORS,
  LIQUID_WORKLET_PARAM_DESCRIPTORS,
} from '../audio/workletParams';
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
  cancelAndHoldAtTime(t: number) {
    this.calls.push({method: 'cancelAndHoldAtTime', args: [t]});
    return this;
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
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class MockOscillatorNode extends MockAudioNode {
  type = 'sine';
  frequency = new MockAudioParam();
  detune = new MockAudioParam();
  onended: (() => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
}

class MockWaveShaperNode extends MockAudioNode {
  curve: Float32Array | null = null;
  oversample = 'none';
}

class MockDelayNode extends MockAudioNode {
  delayTime = new MockAudioParam();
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

class StrictParamMap extends Map<string, MockAudioParam> {
  constructor(
    private readonly workletName: string,
    private readonly unknownLookups: string[],
  ) {
    super();
  }

  override get(key: string): MockAudioParam | undefined {
    const val = super.get(key);
    if (val === undefined) {
      this.unknownLookups.push(`${this.workletName}:${key}`);
    }
    return val;
  }
}

class MockAudioWorkletNode extends MockAudioNode {
  public name: string;
  public parameters: StrictParamMap;
  public port = {
    postMessage: vi.fn(),
  };

  constructor(_ctx: unknown, name: string) {
    super();
    this.name = name;
    this.parameters = new StrictParamMap(name, unknownWorkletParamLookups);

    const descriptors =
      name === 'littoral-liquid-processor'
        ? LIQUID_WORKLET_PARAM_DESCRIPTORS
        : ACTORS_WORKLET_PARAM_DESCRIPTORS;

    for (const desc of descriptors) {
      const param = new MockAudioParam();
      param.value = desc.defaultValue;
      this.parameters.set(desc.name, param);
    }
    createdWorklets.push(this);
  }
}

let createdWorklets: MockAudioWorkletNode[] = [];
let createdContexts: MockAudioContext[] = [];
let unknownWorkletParamLookups: string[] = [];
let schedulerCallback: (() => void) | null = null;
let suspendResumeGate: (() => void) | null = null;

class MockAudioContext {
  public sampleRate = 48000;
  public currentTime = 1.0;
  public state: 'suspended' | 'running' | 'closed' = 'suspended';
  public destination = new MockAudioNode();
  public gains: MockGainNode[] = [];
  public filters: MockBiquadFilterNode[] = [];
  public sources: MockBufferSourceNode[] = [];
  public oscillators: MockOscillatorNode[] = [];
  public waveShapers: MockWaveShaperNode[] = [];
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
    const f = new MockBiquadFilterNode();
    this.filters.push(f);
    return f;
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
  createWaveShaper() {
    const ws = new MockWaveShaperNode();
    this.waveShapers.push(ws);
    return ws;
  }
  createDelay() {
    return new MockDelayNode();
  }
  createOscillator() {
    const o = new MockOscillatorNode();
    this.oscillators.push(o);
    return o;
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
    unknownWorkletParamLookups = [];
    schedulerCallback = null;
    suspendResumeGate = null;

    globalThis.window = {
      AudioContext: MockAudioContext,
      setInterval: vi.fn((cb: () => void) => {
        schedulerCallback = cb;
        return 42;
      }),
      clearInterval: vi.fn(() => {
        schedulerCallback = null;
      }),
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

  it('starts cleanly, uses only canonical AudioWorklet params, deduplicates stepped writes, and handles volume/ducking', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    const engine = new CoastalAudioEngine(mix);

    const started = await engine.start();
    expect(started).toBe(true);
    expect(engine.getIsRunning()).toBe(true);
    expect(createdContexts).toHaveLength(1);
    expect(createdWorklets).toHaveLength(2);

    // Run a few scheduler ticks to exercise worklet param routing
    const ctx = createdContexts[0];
    for (let i = 0; i < 5; i++) {
      ctx.currentTime += 0.12;
      schedulerCallback?.();
    }
    expect(unknownWorkletParamLookups).toEqual([]);

    // Graph order in buildGraph(): gains[0]=duckGain, gains[1]=fadeGain, gains[2]=masterGain
    const duckGain = ctx.gains[0];
    const masterGain = ctx.gains[2];

    // Changing master volume cancels/holds any active start() linearRamp before smoothing
    engine.setMasterVolume(0.55);
    const masterMethods = masterGain.gain.calls.map((c) => c.method);
    const lastHoldIdx = Math.max(
      masterMethods.lastIndexOf('cancelAndHoldAtTime'),
      masterMethods.lastIndexOf('cancelScheduledValues'),
    );
    const lastTargetIdx = masterMethods.lastIndexOf('setTargetAtTime');
    expect(lastHoldIdx).toBeGreaterThan(-1);
    expect(lastTargetIdx).toBeGreaterThan(lastHoldIdx);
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

    // Pause resets transient telemetry, posts clearQueue to actorsWorklet, and suspends context
    engine.telemetry.lightningFlash = 0.85;
    const actors = createdWorklets.find((w) => w.name === 'littoral-actors-processor')!;
    await engine.pause();
    expect(engine.getIsRunning()).toBe(false);
    expect(engine.telemetry.lightningFlash).toBe(0);
    expect(actors.port.postMessage).toHaveBeenCalledWith({type: 'clearQueue'});
    expect(ctx.suspend).toHaveBeenCalled();

    // Dispose stops looping sources, closes context cleanly, and is idempotent
    engine.dispose();
    engine.dispose();
    expect(ctx.close).toHaveBeenCalledTimes(1);
    expect(ctx.sources.length).toBeGreaterThan(0);
    for (const src of ctx.sources) {
      expect(src.stop).toHaveBeenCalled();
    }
    expect(unknownWorkletParamLookups).toEqual([]);
  });

  it('skips wave spawning and zeroes wave worklet parameters when waves are muted', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    mix.waves.enabled = false;
    mix.waves.level = 0;

    const engine = new CoastalAudioEngine(mix);
    await engine.start();

    const ctx = createdContexts[0];
    const liquid = createdWorklets.find((w) => w.name === 'littoral-liquid-processor')!;
    const sourcesBefore = ctx.sources.length;

    // Advance well past normal wave periods
    for (let i = 0; i < 30; i++) {
      ctx.currentTime += 0.5;
      schedulerCallback?.();
    }

    expect(liquid.parameters.get('foamEnabled')!.value).toBe(0);
    expect(liquid.parameters.get('waveBubbleGain')!.value).toBe(0);
    expect(liquid.parameters.get('waveBubbleRate')!.value).toBe(0);
    expect(engine.telemetry.waveEnergy).toBe(0);
    expect(engine.telemetry.backwashEnergy).toBe(0);
    expect(ctx.sources.length).toBe(sourcesBefore);
    expect(unknownWorkletParamLookups).toEqual([]);

    engine.dispose();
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

  it('auditions thunder (with half-wave rectified rumbler), close gulls (driving gullPresenceDuck), foghorn, and harbor bells independently', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    mix.thunder.enabled = true;
    mix.thunder.level = 70;
    mix.birds.enabled = true;
    mix.birds.level = 70;
    mix.birds.variant = 'a';
    mix.foghorn.enabled = true;
    mix.foghorn.level = 70;
    mix.bells.enabled = true;
    mix.bells.level = 70;

    const engine = new CoastalAudioEngine(mix);
    await engine.start();

    const ctx = createdContexts[0];
    const actors = createdWorklets.find((w) => w.name === 'littoral-actors-processor')!;

    // Audition thunder -> uses half-wave rectifier WaveShaperNode
    const shapersBefore = ctx.waveShapers.length;
    engine.auditionLayer('thunder');
    expect(ctx.waveShapers.length).toBeGreaterThan(shapersBefore);
    expect(engine.telemetry.lightningFlash).toBeGreaterThan(0);

    // Audition close gulls -> schedules phrases and triggers gullPresenceDuck on next tick
    engine.auditionLayer('birds');
    ctx.currentTime += 0.1;
    schedulerCallback?.();
    expect(actors.parameters.get('gullPresenceDuck')!.value).toBeCloseTo(0.78, 2);

    // Audition foghorn -> triggers horn without dispatching bellStrike messages
    actors.port.postMessage.mockClear();
    engine.auditionLayer('foghorn');
    const foghornBellCalls = actors.port.postMessage.mock.calls.filter(
      (call) => (call[0] as {type?: string})?.type === 'bellStrike',
    );
    expect(foghornBellCalls).toHaveLength(0);

    // Audition bells -> independently dispatches bellStrike messages to the actors worklet
    engine.auditionLayer('bells');
    const bellStrikeCalls = actors.port.postMessage.mock.calls.filter(
      (call) => (call[0] as {type?: string})?.type === 'bellStrike',
    );
    expect(bellStrikeCalls.length).toBeGreaterThanOrEqual(2);
    expect(unknownWorkletParamLookups).toEqual([]);

    engine.dispose();
  });

  it('cycles smoothly across all 6 Ocean Waves variants (a-f) with variant-specific physics', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    mix.waves.enabled = true;
    mix.waves.level = 75;
    mix.waves.intensity = 60;

    const engine = new CoastalAudioEngine(mix);
    await engine.start();

    const ctx = createdContexts[0];
    const liquid = createdWorklets.find((w) => w.name === 'littoral-liquid-processor')!;

    for (const variant of ['a', 'b', 'c', 'd', 'e', 'f'] as const) {
      const next = cloneMix(mix);
      next.waves.variant = variant;
      engine.setMix(next, 0.12);
      for (let i = 0; i < 8; i++) {
        ctx.currentTime += 0.45;
        schedulerCallback?.();
      }
      if (variant === 'e') {
        // Distant Swell suppresses close foam and bubble plumes
        expect(liquid.parameters.get('foamEnabled')!.value).toBe(0);
        expect(liquid.parameters.get('waveBubbleRate')!.value).toBe(0);
      } else {
        expect(liquid.parameters.get('foamEnabled')!.value).toBe(1);
      }
    }

    expect(unknownWorkletParamLookups).toEqual([]);
    engine.dispose();
  });

  it('band-splits Ocean Waves cleanly with static swell/crest HPFs and gates plunging crashes at 0% intensity', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    mix.waves.enabled = true;
    mix.waves.level = 70;
    mix.waves.intensity = 0;
    mix.waves.variant = 'a';
    // Disable other layers so only waves spawn sources during ticks
    for (const id of ['rain', 'puddles', 'wind', 'thunder', 'birds', 'gravel', 'foghorn', 'bells'] as const) {
      mix[id].enabled = false;
      mix[id].level = 0;
    }

    const engine = new CoastalAudioEngine(mix);
    await engine.start();

    const ctx = createdContexts[0];
    // Static Layer 2 swell HPF (~75 Hz on Variant A) and Layer 4 crest HPF (~195 Hz on Variant A)
    const swellHp = ctx.filters.find(
      (f) => f.type === 'highpass' && f.frequency.value >= 70 && f.frequency.value <= 80,
    );
    const crestHp = ctx.filters.find(
      (f) => f.type === 'highpass' && f.frequency.value >= 190 && f.frequency.value <= 200,
    );
    expect(swellHp).toBeDefined();
    expect(crestHp).toBeDefined();

    // Advance across multiple wave cycles: 0% intensity should never spawn plunging crash sources
    const sourcesBefore = ctx.sources.length;
    for (let i = 0; i < 40; i++) {
      ctx.currentTime += 0.4;
      schedulerCallback?.();
    }
    expect(ctx.sources.length).toBe(sourcesBefore);

    // Raising intensity to 50% keeps static HPFs steady (no dynamic HPF sweep)
    const midMix = cloneMix(mix);
    midMix.waves.intensity = 50;
    engine.setMix(midMix, 0.12);
    expect(swellHp!.frequency.value).toBe(75);
    expect(crestHp!.frequency.value).toBe(195);

    // Switching to Harbor Lapping ('c') tightens swellHp to 95 Hz
    const harborMix = cloneMix(midMix);
    harborMix.waves.variant = 'c';
    engine.setMix(harborMix, 0.12);
    expect(swellHp!.frequency.value).toBe(95);

    engine.dispose();
  });

  it('schedules Few weak-shock N-wave pulses and broadband claps when auditioning thunder', async () => {
    const mix = cloneMix(BUILT_IN_PRESETS[0].layers);
    mix.thunder.enabled = true;
    mix.thunder.level = 70;
    mix.thunder.intensity = 50;
    mix.thunder.variant = 'b';

    const engine = new CoastalAudioEngine(mix);
    await engine.start();

    const ctx = createdContexts[0];
    const sourcesBefore = ctx.sources.length;
    const shapersBefore = ctx.waveShapers.length;

    engine.auditionLayer('thunder');

    const newSources = ctx.sources.slice(sourcesBefore);
    // At least one primary clap must schedule the ~0.14 s N-wave shock buffer with Few playbackRate
    const shockSources = newSources.filter(
      (s) =>
        s.buffer !== null &&
        Math.abs((s.buffer as MockAudioBuffer).duration - 0.14) < 0.01 &&
        s.playbackRate.calls.some((c) => c.method === 'setValueAtTime'),
    );
    expect(shockSources.length).toBeGreaterThanOrEqual(1);
    const rate = shockSources[0].playbackRate.calls[0].args[0];
    expect(rate).toBeGreaterThan(0.25);
    expect(rate).toBeLessThanOrEqual(1.25);
    // Both shock saturation and Stage 3 half-wave rectifier should create WaveShaperNodes
    expect(ctx.waveShapers.length - shapersBefore).toBeGreaterThanOrEqual(2);

    engine.dispose();
  });
});
