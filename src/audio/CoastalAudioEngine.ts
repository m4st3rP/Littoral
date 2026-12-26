import {AudioTelemetry, LayerMixMap, LayerVariant, SoundLayerId} from '../types/soundscape';
import {COASTAL_ACTORS_WORKLET_CODE} from './coastalActorsWorkletCode';
import {
  LIQUID_WORKLET_CODE,
  createSparseGritNoiseBuffer,
  createVelvetNoiseBuffer,
} from './liquidWorkletCode';

interface WaveEventState {
  startTime: number;
  duration: number;
  peakRatio: number;
  amplitude: number;
  panStart: number;
  panEnd: number;
  plunged: boolean;
}

interface ScheduledActorMessage {
  at: number;
  msg: Record<string, unknown>;
}

/**
 * Real-time procedural coastal soundscape synthesizer built purely on Web Audio API.
 * Features dual off-thread AudioWorklets:
 *  - 'littoral-liquid-processor': Velvet Noise foam, Hansen sparse grit rain, van den Doel Minnaert bubbles
 *  - 'littoral-actors-processor': Selfridge/Farnell/Corcos wind, Conan ARMA + PhISM swash-locked shingle,
 *    float32-safe 24-resonator bronze bell buoy with 4-tapper roll ODE, and dual-voice Mindlin RK4 gull syrinx
 * Plus 4-stage Fineberg-Walters-Reiss 3D tortuous thunder, Hirschberg/Gilbert bore-steepened foghorns,
 * ISO 9613-1 distance staging, Dark Velvet Noise reverb, and scene-level spectral/refractory choreography.
 */
export class CoastalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private masterHpf: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private brassCurve: Float32Array<ArrayBuffer> | null = null;
  private hornCurve: Float32Array<ArrayBuffer> | null = null;
  private liquidWorklet: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;
  private actorsWorklet: AudioWorkletNode | null = null;
  private actorsWorkletBlobUrl: string | null = null;

  // Prime-length decorrelated stereo noise buffers (plus fallback velvet/sparse buffers)
  private pinkBufferA: AudioBuffer | null = null;
  private pinkBufferB: AudioBuffer | null = null;
  private brownBufferA: AudioBuffer | null = null;
  private brownBufferB: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;
  private velvetFoamBuffer: AudioBuffer | null = null;
  private sparseRainBuffer: AudioBuffer | null = null;

  // Continuous layer nodes
  private wavesNodes: {
    outGain: GainNode;
    subDuckGain: GainNode;
    baseBedGain: GainNode;
    swellGain: GainNode;
    swellFilter: BiquadFilterNode;
    crestGain: GainNode;
    crestFilter: BiquadFilterNode;
    crestNotch: BiquadFilterNode;
    foamGain: GainNode;
    foamHp: BiquadFilterNode;
    foamShelf: BiquadFilterNode;
    sprayGain: GainNode;
    sprayFilter: BiquadFilterNode;
    bubbleGain: GainNode;
    panner: StereoPannerNode;
  } | null = null;

  private rainNodes: {
    outGain: GainNode;
    sheetGain: GainNode;
    sheetHp: BiquadFilterNode;
    sheetIsoLp: BiquadFilterNode;
    boilingGain: GainNode;
    boilingHp: BiquadFilterNode;
    boilingLp: BiquadFilterNode;
    woodInput: GainNode;
    woodOutGain: GainNode;
  } | null = null;

  private puddlesNodes: {
    outGain: GainNode;
    bubbleGain: GainNode;
    bubbleHp: BiquadFilterNode;
    bubbleLp: BiquadFilterNode;
  } | null = null;

  private windNodes: {
    outGain: GainNode;
    lowGain?: GainNode;
    lowFilter?: BiquadFilterNode;
    midGain?: GainNode;
    midFilter?: BiquadFilterNode;
    whistleGain?: GainNode;
    whistleFilter?: BiquadFilterNode;
    panner?: StereoPannerNode;
  } | null = null;

  private gravelNodes: {
    outGain: GainNode;
    shingleGain?: GainNode;
    shingleFilter?: BiquadFilterNode;
    rattleGain?: GainNode;
    rattleFilter?: BiquadFilterNode;
  } | null = null;

  private thunderOutGain: GainNode | null = null;
  private birdsOutGain: GainNode | null = null;
  private foghornOutGain: GainNode | null = null;

  private activeSources: AudioBufferSourceNode[] = [];
  private tickIntervalId: number | null = null;

  private mix: LayerMixMap;
  private masterVolume = 0.78;
  private fadeMultiplier = 1.0;
  private isRunning = false;
  private isInitialized = false;

  // Stochastic event timers
  private nextWaveAt = 0;
  private nextSecondaryWaveAt = 0;
  private nextWaveFrothAt = 0;
  private nextRainDropAt = 0;
  private nextThunderAt = 0;
  private nextBirdAt = 0;
  private nextGravelClusterAt = 0;
  private nextFoghornAt = 0;
  private nextBellAt = 0;
  private lastWaveVariant: LayerVariant = 'a';

  // Scene-level spectral coexistence, refractory choreography & maritime cadences
  private thunderDuckUntil = 0;
  private foghornActiveUntil = 0;
  private gullSilentUntil = 0;
  private foghornGroupStep = 0;
  private visualGustOu = 0.25;
  private pendingActorMessages: ScheduledActorMessage[] = [];

  private activeWaves: WaveEventState[] = [];
  private simTimeOffset = Math.random() * 1000;
  public readonly telemetry: AudioTelemetry = {
    wavePhase: 0,
    waveEnergy: 0.25,
    backwashEnergy: 0.15,
    gustEnergy: 0.2,
    lightningFlash: 0,
    lastThunderAt: 0,
  };

  constructor(initialMix: LayerMixMap) {
    this.mix = initialMix;
  }

  private handleContextStateChange = (): void => {
    if (this.isRunning && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
  };

  private handleDocumentVisibilityChange = (): void => {
    if (this.isRunning && this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => undefined);
    }
  };

  public async start(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx({latencyHint: 'playback'});
      this.ctx.addEventListener('statechange', this.handleContextStateChange);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleDocumentVisibilityChange);
      }
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (!this.isInitialized) {
      this.buildBuffers();
      await Promise.all([this.initLiquidWorklet(), this.initActorsWorklet()]);
      this.buildGraph();
      this.isInitialized = true;
    }

    const now = this.ctx.currentTime;
    this.isRunning = true;

    this.nextWaveAt = now + 0.1;
    this.nextSecondaryWaveAt = now + 4.2;
    this.nextWaveFrothAt = now + 0.35;
    this.nextRainDropAt = now + 0.25;
    this.nextThunderAt = now + 5.5 + Math.random() * 9;
    this.nextBirdAt = now + 3.0 + Math.random() * 5.5;
    this.nextGravelClusterAt = now + 0.5;
    this.nextFoghornAt = now + 6.5 + Math.random() * 8;
    this.nextBellAt = now + 2.5 + Math.random() * 4.5;
    this.foghornGroupStep = 0;
    this.pendingActorMessages = [];

    this.applyAllParameters(0.32);

    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(Math.max(0.0001, this.masterGain.gain.value), now);
      this.masterGain.gain.linearRampToValueAtTime(this.masterVolume, now + 1.1);
    }

    if (this.tickIntervalId === null) {
      this.tickIntervalId = window.setInterval(() => this.schedulerTick(), 50);
    }
  }

  public async pause(): Promise<void> {
    if (!this.ctx || !this.isRunning) return;
    this.isRunning = false;
    this.pendingActorMessages = [];

    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }

    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.55);
    }

    await new Promise((resolve) => window.setTimeout(resolve, 600));
    if (!this.isRunning && this.ctx && this.ctx.state === 'running') {
      await this.ctx.suspend();
    }
  }

  public setMix(newMix: LayerMixMap, smoothSeconds = 0.22): void {
    const waveVarChanged = (newMix.waves.variant || 'a') !== this.lastWaveVariant;
    this.mix = newMix;
    this.lastWaveVariant = newMix.waves.variant || 'a';
    if (this.isInitialized && this.ctx) {
      if (waveVarChanged && this.isRunning) {
        this.nextWaveAt = Math.min(this.nextWaveAt, this.ctx.currentTime + 0.12);
      }
      this.applyAllParameters(smoothSeconds);
    }
  }

  public setMasterVolume(volume01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume01));
    if (this.ctx && this.masterGain && this.isRunning) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(this.masterVolume, now, 0.08);
    }
  }

  public setFadeMultiplier(multiplier01: number): void {
    this.fadeMultiplier = Math.max(0, Math.min(1, multiplier01));
    if (this.ctx && this.fadeGain) {
      const now = this.ctx.currentTime;
      this.fadeGain.gain.setTargetAtTime(this.fadeMultiplier, now, 0.12);
    }
  }

  /**
   * Immediately auditions sporadic layers so the user can compare A / B / C variants on demand.
   * Never blocked by automatic cross-source refractory timers.
   */
  public auditionLayer(id: SoundLayerId): void {
    if (!this.ctx || !this.isRunning) return;
    const now = this.ctx.currentTime + 0.04;
    if (id === 'thunder') {
      this.spawnThunderEvent(now);
    } else if (id === 'birds') {
      this.spawnCoastalBirdEvent(now, true);
    } else if (id === 'foghorn') {
      const fi = this.mix.foghorn.intensity / 100;
      const v = this.mix.foghorn.variant || 'a';
      const vIdx = v === 'b' ? 1 : v === 'c' ? 2 : 0;
      this.spawnFoghornEvent(now, fi, v);
      if (this.actorsWorklet) {
        // Immediate wave-rocked compound double-strike on the 24-resonator cast-bronze buoy
        this.queueActorMessage(now + 0.36, {
          type: 'bellStrike',
          tapper: Math.floor(Math.random() * 4),
          velocity: 0.3 + fi * 0.14,
          variant: vIdx,
        });
        this.queueActorMessage(now + 0.9, {
          type: 'bellStrike',
          tapper: (1 + Math.floor(Math.random() * 3)) % 4,
          velocity: 0.2 + fi * 0.11,
          variant: vIdx,
        });
      } else {
        this.spawnHarborBellEvent(now + 1.1, fi, v);
      }
    }
  }

  public dispose(): void {
    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
    this.isRunning = false;
    this.pendingActorMessages = [];
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleDocumentVisibilityChange);
    }
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore stopped sources
      }
    }
    this.activeSources = [];
    if (this.liquidWorklet) {
      try {
        this.liquidWorklet.disconnect();
      } catch {
        // Ignore disconnected worklet
      }
      this.liquidWorklet = null;
    }
    if (this.workletBlobUrl) {
      URL.revokeObjectURL(this.workletBlobUrl);
      this.workletBlobUrl = null;
    }
    if (this.actorsWorklet) {
      try {
        this.actorsWorklet.disconnect();
      } catch {
        // Ignore disconnected worklet
      }
      this.actorsWorklet = null;
    }
    if (this.actorsWorkletBlobUrl) {
      URL.revokeObjectURL(this.actorsWorkletBlobUrl);
      this.actorsWorkletBlobUrl = null;
    }
    if (this.ctx) {
      this.ctx.removeEventListener('statechange', this.handleContextStateChange);
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.isInitialized = false;
  }

  private async initLiquidWorklet(): Promise<void> {
    if (!this.ctx || !this.ctx.audioWorklet) return;
    try {
      const blob = new Blob([LIQUID_WORKLET_CODE], {type: 'application/javascript'});
      const url = URL.createObjectURL(blob);
      this.workletBlobUrl = url;
      await this.ctx.audioWorklet.addModule(url);
      this.liquidWorklet = new AudioWorkletNode(this.ctx, 'littoral-liquid-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 5,
        outputChannelCount: [2, 2, 2, 2, 2],
      });
    } catch {
      this.liquidWorklet = null;
    }
  }

  private async initActorsWorklet(): Promise<void> {
    if (!this.ctx || !this.ctx.audioWorklet) return;
    try {
      const blob = new Blob([COASTAL_ACTORS_WORKLET_CODE], {type: 'application/javascript'});
      const url = URL.createObjectURL(blob);
      this.actorsWorkletBlobUrl = url;
      await this.ctx.audioWorklet.addModule(url);
      this.actorsWorklet = new AudioWorkletNode(this.ctx, 'littoral-actors-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 4,
        outputChannelCount: [2, 2, 2, 2],
      });
    } catch {
      this.actorsWorklet = null;
    }
  }

  private setWorkletParam(name: string, value: number, now: number, tau = 0.16): void {
    if (!this.liquidWorklet) return;
    const param = this.liquidWorklet.parameters.get(name);
    if (param) {
      param.setTargetAtTime(value, now, tau);
    }
  }

  private setActorsParam(name: string, value: number, now: number, tau = 0.16): void {
    if (!this.actorsWorklet) return;
    const param = this.actorsWorklet.parameters.get(name);
    if (param) {
      param.setTargetAtTime(value, now, tau);
    }
  }

  private queueActorMessage(at: number, msg: Record<string, unknown>): void {
    if (!this.actorsWorklet) return;
    if (this.ctx && at <= this.ctx.currentTime + 0.055) {
      this.actorsWorklet.port.postMessage(msg);
      return;
    }
    this.pendingActorMessages.push({at, msg});
  }

  private buildBuffers(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;

    this.pinkBufferA = this.createPinkNoiseBuffer(sr, 13.1);
    this.pinkBufferB = this.createPinkNoiseBuffer(sr, 19.3);
    this.brownBufferA = this.createBrownNoiseBuffer(sr, 17.7);
    this.brownBufferB = this.createBrownNoiseBuffer(sr, 23.9);
    this.whiteBuffer = this.createWhiteNoiseBuffer(sr, 11.3);
    this.velvetFoamBuffer = createVelvetNoiseBuffer(this.ctx, 13.7, 480);
    this.sparseRainBuffer = createSparseGritNoiseBuffer(this.ctx, 14.3, 340, 0.54);

    // Warm soft-clipping transfer curve
    const curveLen = 1024;
    const curve = new Float32Array(new ArrayBuffer(curveLen * 4));
    // Asymmetric Hirschberg/Gilbert nonlinear bore wave-steepening curve (even + odd brass harmonics)
    const hCurve = new Float32Array(new ArrayBuffer(curveLen * 4));
    const dcBias = Math.tanh(2.55 * 0.14);
    for (let i = 0; i < curveLen; i++) {
      const x = (i * 2) / curveLen - 1;
      curve[i] = Math.tanh(x * 2.15) * 0.92;
      hCurve[i] = (Math.tanh(2.55 * (x + 0.14)) - dcBias) * 0.88;
    }
    this.brassCurve = curve;
    this.hornCurve = hCurve;
  }

  private createPinkNoiseBuffer(sampleRate: number, seconds: number): AudioBuffer {
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx!.createBuffer(2, length, sampleRate);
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
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.969 * b2 + white * 0.153852;
        b3 = 0.8665 * b3 + white * 0.3104856;
        b4 = 0.55 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.095;
        b6 = white * 0.115926;
      }
      this.crossfadeLoopEdges(data, Math.floor(sampleRate * 0.4));
    }
    return buffer;
  }

  private createBrownNoiseBuffer(sampleRate: number, seconds: number): AudioBuffer {
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx!.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.022 * white) / 1.022;
        data[i] = Math.max(-1, Math.min(1, lastOut * 3.1));
      }
      this.crossfadeLoopEdges(data, Math.floor(sampleRate * 0.5));
    }
    return buffer;
  }

  private createWhiteNoiseBuffer(sampleRate: number, seconds: number): AudioBuffer {
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx!.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * 0.55;
      }
      this.crossfadeLoopEdges(data, Math.floor(sampleRate * 0.25));
    }
    return buffer;
  }

  private crossfadeLoopEdges(data: Float32Array, fadeSamples: number): void {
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

  /**
   * Dark Velvet Noise (DVN) diffuse coastal reverb impulse:
   * Gradually decreases pulse density and widens impulses over decay time to produce
   * a smooth, non-metallic outdoor marine reflection tail with humid air absorption.
   */
  private createCoastalReverbImpulse(): AudioBuffer {
    const sr = this.ctx!.sampleRate;
    const duration = 3.6;
    const length = Math.floor(sr * duration);
    const impulse = this.ctx!.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let cursor = Math.floor(sr * 0.008);
      while (cursor < length) {
        const t = cursor / length;
        const density = 2600 - t * 1850; // 2600 pps early -> 750 pps late diffuse tail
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

      // Progressive ISO marine-air lowpass smoothing across the DVN tail
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const alpha = 0.06 + (1 - t) * 0.24;
        lp += alpha * (data[i] - lp);
        data[i] = lp * 0.85;
      }
    }
    return impulse;
  }

  private createLoopingSource(buffer: AudioBuffer, playbackRate = 1.0): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.playbackRate.value = playbackRate;
    src.start(0, Math.random() * buffer.duration);
    this.activeSources.push(src);
    return src;
  }

  private buildGraph(): void {
    const ctx = this.ctx!;

    // 25Hz master HPF removes sub-audible DC/brown drift so compressor headroom stays clean
    this.masterHpf = ctx.createBiquadFilter();
    this.masterHpf.type = 'highpass';
    this.masterHpf.frequency.value = 25;
    this.masterHpf.Q.value = 0.707;

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -4;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = 2.2;
    this.compressor.attack.value = 0.02;
    this.compressor.release.value = 0.18;

    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = this.fadeMultiplier;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    this.masterHpf.connect(this.compressor);
    this.compressor.connect(this.fadeGain);
    this.fadeGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this.createCoastalReverbImpulse();
    this.reverbSendGain = ctx.createGain();
    this.reverbSendGain.gain.value = 0.48;
    this.reverbNode.connect(this.reverbSendGain);
    this.reverbSendGain.connect(this.masterHpf);

    this.buildWavesLayer();
    this.buildRainLayer();
    this.buildPuddlesLayer();
    this.buildWindLayer();
    this.buildGravelLayer();

    this.thunderOutGain = ctx.createGain();
    this.thunderOutGain.gain.value = 0;
    this.thunderOutGain.connect(this.masterHpf);
    const thunderRevSend = ctx.createGain();
    thunderRevSend.gain.value = 0.85;
    this.thunderOutGain.connect(thunderRevSend);
    thunderRevSend.connect(this.reverbNode);

    this.birdsOutGain = ctx.createGain();
    this.birdsOutGain.gain.value = 0;
    const birdsDry = ctx.createGain();
    birdsDry.gain.value = 0.88;
    const birdsWet = ctx.createGain();
    birdsWet.gain.value = 0.46;
    this.birdsOutGain.connect(birdsDry);
    birdsDry.connect(this.masterHpf);
    this.birdsOutGain.connect(birdsWet);
    birdsWet.connect(this.reverbNode);
    if (this.actorsWorklet) {
      // Output 3: Dual-voice Takens-Bogdanov Mindlin RK4 avian syrinx + Doppler flyby
      this.actorsWorklet.connect(this.birdsOutGain, 3);
    }

    this.foghornOutGain = ctx.createGain();
    this.foghornOutGain.gain.value = 0;
    // Foghorns & harbor bells sit predominantly in open marine space (44% direct, 92% marine fog reverb)
    const fogDry = ctx.createGain();
    fogDry.gain.value = 0.44;
    const fogWet = ctx.createGain();
    fogWet.gain.value = 0.92;
    this.foghornOutGain.connect(fogDry);
    fogDry.connect(this.masterHpf);
    this.foghornOutGain.connect(fogWet);
    fogWet.connect(this.reverbNode);
    if (this.actorsWorklet) {
      // Output 2: Float32-safe 24-resonator cast-bronze harbor bell buoy + 4-tapper roll ODE
      const bellBus = ctx.createGain();
      bellBus.gain.value = 0.92;
      this.actorsWorklet.connect(bellBus, 2);
      bellBus.connect(this.foghornOutGain);
    }
  }

  /**
   * 6-Layer Physically Grounded Hydro-Acoustic Ocean Wave Architecture:
   * 1. Deep Ocean Floor Bed (uncorrelated stereo brown/pink, HPF 25Hz, LPF 230Hz, infragravity drift)
   * 2. Far-Field Rolling Swells (ISO 9613-1 100m dual-pole LPF + gentle low-Q swell LPF)
   * 3. Plunging Crash & Air-Tube Thump (spawned per breaking wave: 50-78Hz air-tube + 300Hz cavity collapse)
   * 4. Turbulent Crest & Hinze-Scale Surf Wall (Deane-Stokes 2-4kHz spectral knee, low-Q <= 0.65, lateral peel)
   * 5. Swash & Trailing Velvet Foam Fizz (low-density 320-820 pps Velvet Noise, phase-lagged behind crest)
   * 6. Close-Shoreline van den Doel Minnaert Bubble Plume (off-thread 20-voice rising-pitch bubble pool)
   */
  private buildWavesLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    // Sub-Bass Priority Arbiter: lets close thunder peaks duck surf sub-bass by 3-4.5 dB
    // (20 ms attack / 1.5 s release) without attenuating surf foam or bubble presence
    const subDuckGain = ctx.createGain();
    subDuckGain.gain.value = 1.0;
    subDuckGain.connect(outGain);

    // Lateral panner for close breaking crests & peeling surf walls
    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    panner.connect(outGain);

    // Layer 1: Deep Ocean Floor Bed (wide uncorrelated stereo, prevents silence drop between sets)
    const bedSrc = this.createLoopingSource(this.brownBufferB!, 0.92);
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = 215;
    bedFilter.Q.value = 0.5;
    const baseBedGain = ctx.createGain();
    baseBedGain.gain.value = 0.16;
    bedSrc.connect(bedFilter);
    bedFilter.connect(baseBedGain);
    baseBedGain.connect(subDuckGain);

    // Layer 2: Far-Field Rolling Swells with physical ISO 9613-1 100m air absorption (5.15 + 8.75 kHz)
    const swellSrc = this.createLoopingSource(this.brownBufferA!, 0.98);
    const isoLp1 = ctx.createBiquadFilter();
    isoLp1.type = 'lowpass';
    isoLp1.frequency.value = 5150;
    isoLp1.Q.value = 0.5;
    const swellFilter = ctx.createBiquadFilter();
    swellFilter.type = 'lowpass';
    swellFilter.frequency.value = 260;
    swellFilter.Q.value = 0.55; // Strictly low-Q to eliminate aeroacoustic wind coloration
    const swellGain = ctx.createGain();
    swellGain.gain.value = 0.08;
    swellSrc.connect(isoLp1);
    isoLp1.connect(swellFilter);
    swellFilter.connect(swellGain);
    swellGain.connect(subDuckGain); // Wide stereo far-field bed

    // Layer 4: Turbulent Crest & Deane-Stokes Hinze-Scale Surf Wall (2-4kHz spectral knee)
    const crestSrc = this.createLoopingSource(this.pinkBufferA!, 1.0);
    const crestFilter = ctx.createBiquadFilter();
    crestFilter.type = 'lowpass';
    crestFilter.frequency.value = 2400;
    crestFilter.Q.value = 0.52;
    const crestNotch = ctx.createBiquadFilter();
    crestNotch.type = 'peaking';
    crestNotch.frequency.value = 580;
    crestNotch.Q.value = 1.05;
    crestNotch.gain.value = -5.5;
    const crestGain = ctx.createGain();
    crestGain.gain.value = 0.03;
    crestSrc.connect(crestFilter);
    crestFilter.connect(crestNotch);
    crestNotch.connect(crestGain);
    crestGain.connect(panner);

    // Layer 5: Phase-Lagged Swash & Smooth Velvet Foam Fizz (1750-2700 pps, silky non-static shimmer)
    const foamHp = ctx.createBiquadFilter();
    foamHp.type = 'highpass';
    foamHp.frequency.value = 3200;
    foamHp.Q.value = 0.55;
    const foamShelf = ctx.createBiquadFilter();
    foamShelf.type = 'highshelf';
    foamShelf.frequency.value = 6500;
    foamShelf.gain.value = 0;
    const foamLp = ctx.createBiquadFilter();
    foamLp.type = 'lowpass';
    foamLp.frequency.value = 8200;
    foamLp.Q.value = 0.5;
    const foamGain = ctx.createGain();
    foamGain.gain.value = 0.003;

    if (this.liquidWorklet) {
      this.liquidWorklet.connect(foamHp, 0);
    } else if (this.velvetFoamBuffer) {
      const foamFallback = this.createLoopingSource(this.velvetFoamBuffer, 1.0);
      foamFallback.connect(foamHp);
    }
    foamHp.connect(foamShelf);
    foamShelf.connect(foamLp);
    foamLp.connect(foamGain);
    foamGain.connect(panner);

    // Classic spray path (used for Original Surf Variant C comparison & light upper mist)
    const spraySrc = this.createLoopingSource(this.whiteBuffer!, 1.0);
    const sprayFilter = ctx.createBiquadFilter();
    sprayFilter.type = 'highpass';
    sprayFilter.frequency.value = 2400;
    const sprayGain = ctx.createGain();
    sprayGain.gain.value = 0.003;
    spraySrc.connect(sprayFilter);
    sprayFilter.connect(sprayGain);
    sprayGain.connect(panner);

    // Layer 6: Close-Shoreline van den Doel Minnaert Bubble Plume (Worklet Output 1)
    const bubbleHp = ctx.createBiquadFilter();
    bubbleHp.type = 'highpass';
    bubbleHp.frequency.value = 480;
    const bubbleLp = ctx.createBiquadFilter();
    bubbleLp.type = 'lowpass';
    bubbleLp.frequency.value = 6800;
    const bubbleGain = ctx.createGain();
    bubbleGain.gain.value = 0.22;
    if (this.liquidWorklet) {
      this.liquidWorklet.connect(bubbleHp, 1);
      bubbleHp.connect(bubbleLp);
      bubbleLp.connect(bubbleGain);
      bubbleGain.connect(outGain);
    }

    outGain.connect(this.masterHpf!);
    const waveRevSend = ctx.createGain();
    waveRevSend.gain.value = 0.16;
    outGain.connect(waveRevSend);
    waveRevSend.connect(this.reverbNode!);

    this.wavesNodes = {
      outGain,
      subDuckGain,
      baseBedGain,
      swellGain,
      swellFilter,
      crestGain,
      crestFilter,
      crestNotch,
      foamGain,
      foamHp,
      foamShelf,
      sprayGain,
      sprayFilter,
      bubbleGain,
      panner,
    };
  }

  /**
   * 3-Layer Physically Grounded Coastal Rain Architecture (puddle bubbles separated into Rain Puddles layer):
   * 1. Far-Field Diffuse Sheet: Smooth 2200 pps Velvet + Kellet stereo pink -> HPF + ISO 9613-1 LPF
   * 2. Mid-Field Granular / "Boiling" Anti-Wind Bridge: Hansen width-extended sparse grit noise
   * 3. Foreground Discrete Surface Impacts: Open coastal patter, canopy drips, or Farnell wood modal bank
   */
  private buildRainLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    // Layer 1: Far-Field Diffuse Sheet (uncorrelated L/R, HPF + ISO 9613-1 distance LPF, NO narrow bandpass!)
    const sheetHp = ctx.createBiquadFilter();
    sheetHp.type = 'highpass';
    sheetHp.frequency.value = 2800;
    sheetHp.Q.value = 0.55;
    const sheetIsoLp = ctx.createBiquadFilter();
    sheetIsoLp.type = 'lowpass';
    sheetIsoLp.frequency.value = 6500; // ISO 9613-1 ~50m outdoor air absorption
    sheetIsoLp.Q.value = 0.5;
    const sheetGain = ctx.createGain();
    sheetGain.gain.value = 0.22;

    if (this.liquidWorklet) {
      this.liquidWorklet.connect(sheetHp, 3);
    } else {
      const sheetFallback = this.createLoopingSource(this.pinkBufferB!, 1.03);
      sheetFallback.connect(sheetHp);
    }
    sheetHp.connect(sheetIsoLp);
    sheetIsoLp.connect(sheetGain);
    sheetGain.connect(outGain);

    // Layer 2: Mid-Field Granular / "Boiling" Anti-Wind Bridge (Hansen Sparse Grit Noise)
    const boilingHp = ctx.createBiquadFilter();
    boilingHp.type = 'highpass';
    boilingHp.frequency.value = 1050;
    boilingHp.Q.value = 0.55;
    const boilingLp = ctx.createBiquadFilter();
    boilingLp.type = 'lowpass';
    boilingLp.frequency.value = 7800;
    boilingLp.Q.value = 0.55;
    const boilingGain = ctx.createGain();
    boilingGain.gain.value = 0.24;

    if (this.liquidWorklet) {
      this.liquidWorklet.connect(boilingHp, 2);
    } else if (this.sparseRainBuffer) {
      const sparseFallback = this.createLoopingSource(this.sparseRainBuffer, 1.0);
      sparseFallback.connect(boilingHp);
    }
    boilingHp.connect(boilingLp);
    boilingLp.connect(boilingGain);
    boilingGain.connect(outGain);

    // Farnell Wood Modal Resonator Bank (for Variant C: Wood Deck)
    const woodInput = ctx.createGain();
    woodInput.gain.value = 1.0;
    const woodOutGain = ctx.createGain();
    woodOutGain.gain.value = 0;
    const woodModes = [
      {f: 125, q: 1.8, g: 0.42},
      {f: 250, q: 2.2, g: 0.55},
      {f: 395, q: 2.5, g: 0.48},
      {f: 560, q: 2.7, g: 0.36},
      {f: 790, q: 3.0, g: 0.28},
    ];
    for (const m of woodModes) {
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = m.f;
      bp.Q.value = m.q;
      const mg = ctx.createGain();
      mg.gain.value = m.g;
      woodInput.connect(bp);
      bp.connect(mg);
      mg.connect(woodOutGain);
    }
    woodOutGain.connect(outGain);

    outGain.connect(this.masterHpf!);
    const rainRevSend = ctx.createGain();
    rainRevSend.gain.value = 0.14;
    outGain.connect(rainRevSend);
    rainRevSend.connect(this.reverbNode!);

    this.rainNodes = {
      outGain,
      sheetGain,
      sheetHp,
      sheetIsoLp,
      boilingGain,
      boilingHp,
      boilingLp,
      woodInput,
      woodOutGain,
    };
  }

  /**
   * Dedicated Rain Puddles Layer:
   * Receives off-thread 48-voice van den Doel rising-pitch Minnaert puddle bubbles
   * + Liu et al. dipole impact clicks (Worklet Output 4) plus foreground water-on-water drops.
   */
  private buildPuddlesLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    const bubbleHp = ctx.createBiquadFilter();
    bubbleHp.type = 'highpass';
    bubbleHp.frequency.value = 320;
    bubbleHp.Q.value = 0.6;

    const bubbleLp = ctx.createBiquadFilter();
    bubbleLp.type = 'lowpass';
    bubbleLp.frequency.value = 7200;
    bubbleLp.Q.value = 0.55;

    const bubbleGain = ctx.createGain();
    bubbleGain.gain.value = 0.62;

    if (this.liquidWorklet) {
      this.liquidWorklet.connect(bubbleHp, 4);
      bubbleHp.connect(bubbleLp);
      bubbleLp.connect(bubbleGain);
      bubbleGain.connect(outGain);
    }

    outGain.connect(this.masterHpf!);
    const puddleRevSend = ctx.createGain();
    puddleRevSend.gain.value = 0.18;
    outGain.connect(puddleRevSend);
    puddleRevSend.connect(this.reverbNode!);

    this.puddlesNodes = {
      outGain,
      bubbleGain,
      bubbleHp,
      bubbleLp,
    };
  }

  private buildWindLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    outGain.connect(this.masterHpf!);
    const windRevSend = ctx.createGain();
    windRevSend.gain.value = 0.22;
    outGain.connect(windRevSend);
    windRevSend.connect(this.reverbNode!);

    // Primary path: off-thread Selfridge/Farnell/Corcos physical wind AudioWorklet (Output 0)
    if (this.actorsWorklet) {
      this.actorsWorklet.connect(outGain, 0);
      this.windNodes = {outGain};
      return;
    }

    // Fallback when AudioWorklet is unavailable
    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    panner.connect(outGain);

    const lowSrc = this.createLoopingSource(this.brownBufferB!, 1.07);
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'bandpass';
    lowFilter.frequency.value = 110;
    lowFilter.Q.value = 0.75;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.06;
    lowSrc.connect(lowFilter);
    lowFilter.connect(lowGain);
    lowGain.connect(panner);

    const midSrc = this.createLoopingSource(this.pinkBufferA!, 0.94);
    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'bandpass';
    midFilter.frequency.value = 240;
    midFilter.Q.value = 0.9;
    const midGain = ctx.createGain();
    midGain.gain.value = 0.02;
    midSrc.connect(midFilter);
    midFilter.connect(midGain);
    midGain.connect(panner);

    const whistleSrc = this.createLoopingSource(this.pinkBufferB!, 1.13);
    const whistleFilter = ctx.createBiquadFilter();
    whistleFilter.type = 'bandpass';
    whistleFilter.frequency.value = 540;
    whistleFilter.Q.value = 6.5;
    const whistleGain = ctx.createGain();
    whistleGain.gain.value = 0.0001;
    whistleSrc.connect(whistleFilter);
    whistleFilter.connect(whistleGain);
    whistleGain.connect(panner);

    this.windNodes = {
      outGain,
      lowGain,
      lowFilter,
      midGain,
      midFilter,
      whistleGain,
      whistleFilter,
      panner,
    };
  }

  private buildGravelLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    outGain.connect(this.masterHpf!);
    const gravelRevSend = ctx.createGain();
    gravelRevSend.gain.value = 0.1;
    outGain.connect(gravelRevSend);
    gravelRevSend.connect(this.reverbNode!);

    // Primary path: off-thread Conan ARMA + Cook PhISM + Thorne D^-0.9 swash-locked shingle (Output 1)
    if (this.actorsWorklet) {
      this.actorsWorklet.connect(outGain, 1);
      this.gravelNodes = {outGain};
      return;
    }

    // Fallback pure shoreline shingle & stone drag (zero foam fizz — foam stays in Ocean Waves)
    const shingleSrc = this.createLoopingSource(this.pinkBufferB!, 1.18);
    const shingleFilter = ctx.createBiquadFilter();
    shingleFilter.type = 'bandpass';
    shingleFilter.frequency.value = 1280;
    shingleFilter.Q.value = 1.35;
    const shingleGain = ctx.createGain();
    shingleGain.gain.value = 0.015;
    shingleSrc.connect(shingleFilter);
    shingleFilter.connect(shingleGain);
    shingleGain.connect(outGain);

    const rattleSrc = this.createLoopingSource(this.brownBufferA!, 1.09);
    const rattleFilter = ctx.createBiquadFilter();
    rattleFilter.type = 'bandpass';
    rattleFilter.frequency.value = 640;
    rattleFilter.Q.value = 1.15;
    const rattleGain = ctx.createGain();
    rattleGain.gain.value = 0.015;
    rattleSrc.connect(rattleFilter);
    rattleFilter.connect(rattleGain);
    rattleGain.connect(outGain);

    this.gravelNodes = {
      outGain,
      shingleGain,
      shingleFilter,
      rattleGain,
      rattleFilter,
    };
  }

  private applyAllParameters(tau = 0.2): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    const toGain = (enabled: boolean, level: number, scale: number) =>
      enabled ? Math.pow(level / 100, 1.35) * scale : 0;

    // 1. Waves parameters per variant
    if (this.wavesNodes) {
      const w = this.mix.waves;
      const wi = w.intensity / 100;
      const v = w.variant || 'a';
      this.wavesNodes.outGain.gain.setTargetAtTime(toGain(w.enabled, w.level, 0.94), now, tau);

      if (v === 'c') {
        // Original Surf (C): baseline comparison with flat-foam anti-wind cleanup
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.45, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-7.0, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(3400, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(-1.5, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.04, now, tau);
      } else if (v === 'b') {
        // Spilling Beach (B): gentle sandy-slope spilling breakers + silky Velvet foam swash
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.5, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-6.0, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(3000, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(0, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.11 + wi * 0.07, now, tau);
      } else {
        // Hydro-Acoustic Surf (A): full 6-layer plunging + Hinze-scale wall + Velvet foam + Minnaert bubbles
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.54, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-5.5, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(3200, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(0.5, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.13 + wi * 0.09, now, tau);
      }
    }

    // 2. Rain parameters per variant (pure rain without standing puddle bubbles)
    if (this.rainNodes) {
      const r = this.mix.rain;
      const ri = r.intensity / 100;
      const v = r.variant || 'a';
      this.rainNodes.outGain.gain.setTargetAtTime(toGain(r.enabled, r.level, 0.72), now, tau);

      if (v === 'b') {
        // Canopy Foliage: high diffuse leaf-patter bed + coalesced heavy edge drips
        this.rainNodes.sheetHp.frequency.setTargetAtTime(2400 - ri * 1200, now, tau);
        this.rainNodes.sheetIsoLp.frequency.setTargetAtTime(6400 - ri * 900, now, tau);
        this.rainNodes.boilingHp.frequency.setTargetAtTime(1650 - ri * 450, now, tau);
        this.rainNodes.boilingLp.frequency.setTargetAtTime(7200, now, tau);
        this.rainNodes.woodOutGain.gain.setTargetAtTime(0.0001, now, tau);
      } else if (v === 'c') {
        // Wood Deck: Farnell wood modal bank + warm ISO-muffled outdoor rain sheet
        this.rainNodes.sheetHp.frequency.setTargetAtTime(1350 - ri * 650, now, tau);
        this.rainNodes.sheetIsoLp.frequency.setTargetAtTime(3600 - ri * 800, now, tau);
        this.rainNodes.boilingHp.frequency.setTargetAtTime(820, now, tau);
        this.rainNodes.boilingLp.frequency.setTargetAtTime(4800, now, tau);
        this.rainNodes.woodOutGain.gain.setTargetAtTime(1.15 + ri * 0.35, now, tau);
      } else {
        // Open Shower (A): ISO air-absorbed sheet + Hansen sparse boiling rain patter
        this.rainNodes.sheetHp.frequency.setTargetAtTime(2500 - ri * 1650, now, tau);
        this.rainNodes.sheetIsoLp.frequency.setTargetAtTime(6400 - ri * 1500, now, tau);
        this.rainNodes.boilingHp.frequency.setTargetAtTime(1150 - ri * 320, now, tau);
        this.rainNodes.boilingLp.frequency.setTargetAtTime(8000 - ri * 1300, now, tau);
        this.rainNodes.woodOutGain.gain.setTargetAtTime(0.0001, now, tau);
      }
    }

    // 2b. Dedicated Rain Puddles parameters per variant
    if (this.puddlesNodes) {
      const p = this.mix.puddles;
      const pi = p.intensity / 100;
      const v = p.variant || 'a';
      this.puddlesNodes.outGain.gain.setTargetAtTime(toGain(p.enabled, p.level, 0.78), now, tau);

      if (v === 'b') {
        // Deep Puddles: warmer lowpass, deeper resonant pool body
        this.puddlesNodes.bubbleHp.frequency.setTargetAtTime(240, now, tau);
        this.puddlesNodes.bubbleLp.frequency.setTargetAtTime(4400 - pi * 600, now, tau);
        this.puddlesNodes.bubbleGain.gain.setTargetAtTime(0.68 + pi * 0.28, now, tau);
      } else if (v === 'c') {
        // Eaves & Drips: calmer bubble bed so foreground heavy drops lead clearly
        this.puddlesNodes.bubbleHp.frequency.setTargetAtTime(320, now, tau);
        this.puddlesNodes.bubbleLp.frequency.setTargetAtTime(6200, now, tau);
        this.puddlesNodes.bubbleGain.gain.setTargetAtTime(0.36 + pi * 0.22, now, tau);
      } else {
        // Tide Pool (A): full-spectrum Minnaert puddle bubbles & dipole surface clicks
        this.puddlesNodes.bubbleHp.frequency.setTargetAtTime(340, now, tau);
        this.puddlesNodes.bubbleLp.frequency.setTargetAtTime(7600 - pi * 900, now, tau);
        this.puddlesNodes.bubbleGain.gain.setTargetAtTime(0.62 + pi * 0.28, now, tau);
      }
    }

    // 3. Wind master level + off-thread actors worklet params
    const windVarIdx =
      (this.mix.wind.variant || 'a') === 'b' ? 1 : (this.mix.wind.variant || 'a') === 'c' ? 2 : 0;
    if (this.windNodes) {
      const wi = this.mix.wind;
      this.windNodes.outGain.gain.setTargetAtTime(toGain(wi.enabled, wi.level, 0.78), now, tau);
    }
    this.setActorsParam('windEnabled', this.mix.wind.enabled && this.mix.wind.level > 0 ? 1 : 0, now, 0.05);
    this.setActorsParam('windIntensity', this.mix.wind.intensity / 100, now, tau);
    this.setActorsParam('windVariant', windVarIdx, now, 0.04);

    // 4. Shoreline Gravel per variant (pure rolling stones & shingle, zero foam fizz)
    const gravVarIdx =
      (this.mix.gravel.variant || 'a') === 'b' ? 1 : (this.mix.gravel.variant || 'a') === 'c' ? 2 : 0;
    if (this.gravelNodes) {
      const g = this.mix.gravel;
      const gi = g.intensity / 100;
      const v = g.variant || 'a';
      this.gravelNodes.outGain.gain.setTargetAtTime(toGain(g.enabled, g.level, 0.78), now, tau);

      if (this.gravelNodes.shingleFilter && this.gravelNodes.rattleFilter) {
        if (v === 'b') {
          this.gravelNodes.shingleFilter.frequency.setTargetAtTime(1220 - gi * 440, now, tau);
          this.gravelNodes.shingleFilter.Q.setTargetAtTime(1.65, now, tau);
          this.gravelNodes.rattleFilter.frequency.setTargetAtTime(680 - gi * 210, now, tau);
        } else if (v === 'c') {
          this.gravelNodes.shingleFilter.frequency.setTargetAtTime(840 - gi * 360, now, tau);
          this.gravelNodes.shingleFilter.Q.setTargetAtTime(1.45, now, tau);
          this.gravelNodes.rattleFilter.frequency.setTargetAtTime(460 - gi * 170, now, tau);
        } else {
          this.gravelNodes.shingleFilter.frequency.setTargetAtTime(1580 - gi * 560, now, tau);
          this.gravelNodes.shingleFilter.Q.setTargetAtTime(1.3, now, tau);
          this.gravelNodes.rattleFilter.frequency.setTargetAtTime(860 - gi * 260, now, tau);
        }
      }
    }
    this.setActorsParam(
      'gravelEnabled',
      this.mix.gravel.enabled && this.mix.gravel.level > 0 ? 1 : 0,
      now,
      0.05,
    );
    this.setActorsParam('gravelIntensity', this.mix.gravel.intensity / 100, now, tau);
    this.setActorsParam('gravelVariant', gravVarIdx, now, 0.04);

    if (this.thunderOutGain) {
      const th = this.mix.thunder;
      this.thunderOutGain.gain.setTargetAtTime(toGain(th.enabled, th.level, 0.96), now, tau);
    }

    if (this.birdsOutGain) {
      const b = this.mix.birds;
      this.birdsOutGain.gain.setTargetAtTime(toGain(b.enabled, b.level, 0.64), now, tau);
    }
    this.setActorsParam('birdsEnabled', this.mix.birds.enabled && this.mix.birds.level > 0 ? 1 : 0, now, 0.04);

    if (this.foghornOutGain) {
      const f = this.mix.foghorn;
      this.foghornOutGain.gain.setTargetAtTime(toGain(f.enabled, f.level, 0.78), now, tau);
    }
    const fogVarIdx =
      (this.mix.foghorn.variant || 'a') === 'b' ? 1 : (this.mix.foghorn.variant || 'a') === 'c' ? 2 : 0;
    this.setActorsParam(
      'bellEnabled',
      this.mix.foghorn.enabled && this.mix.foghorn.level > 0 ? 1 : 0,
      now,
      0.06,
    );
    this.setActorsParam('bellIntensity', this.mix.foghorn.intensity / 100, now, tau);
    this.setActorsParam('bellVariant', fogVarIdx, now, 0.05);
  }

  private schedulerTick(): void {
    if (!this.ctx || !this.isRunning) return;
    const now = this.ctx.currentTime;
    const t = now + this.simTimeOffset;

    if (this.telemetry.lightningFlash > 0.002) {
      this.telemetry.lightningFlash *= 0.86;
    } else {
      this.telemetry.lightningFlash = 0;
    }

    // 1. 6-Layer Physically Grounded Hydro-Acoustic Ocean Wave Engine
    // Wave Group State Machine summing three incommensurable periods + slow infragravity drift
    const wavesCfg = this.mix.waves;
    const wi = wavesCfg.intensity / 100;
    const waveVar: LayerVariant = wavesCfg.variant || 'a';
    const infragravity =
      0.74 +
      0.16 * Math.sin((t * 2 * Math.PI) / 41.3) +
      0.1 * Math.sin((t * 2 * Math.PI) / 67.9 + 1.7);
    const waveGroupEnv =
      0.55 +
      0.2 * Math.sin((t * 2 * Math.PI) / 8.7) +
      0.15 * Math.sin((t * 2 * Math.PI) / 11.3 + 0.9) +
      0.1 * Math.sin((t * 2 * Math.PI) / 13.1 + 2.3);

    if (now >= this.nextWaveAt) {
      const periodScale = waveVar === 'b' ? 1.15 : 1.0;
      const minPeriod = (9.2 - wi * 4.5) * periodScale;
      const maxPeriod = (14.4 - wi * 6.0) * periodScale;
      const duration = minPeriod + Math.random() * (maxPeriod - minPeriod);
      // Asymmetric Stokes/bore crest peaking near ~0.37 of period (never symmetric 0.50 sine!)
      const peakRatio = 0.31 + Math.random() * 0.1 - wi * 0.05;
      const setBoost = 0.62 + waveGroupEnv * 0.52;
      const amplitude = Math.min(1.18, (0.45 + Math.random() * 0.55) * setBoost);
      // Lateral peel across stereo over 1.3-2.8s as the breaker travels along the shoreline
      const peelDir = Math.random() < 0.5 ? 1 : -1;
      const peelSpan = 0.32 + wi * 0.36;
      const panStart = peelDir * (-peelSpan * (0.45 + Math.random() * 0.45));
      const panEnd = peelDir * (peelSpan * (0.45 + Math.random() * 0.45));

      this.activeWaves.push({
        startTime: now,
        duration,
        peakRatio,
        amplitude,
        panStart,
        panEnd,
        plunged: false,
      });

      // Leave genuine quiet troughs between wave sets while overlapping slightly in heavy storms
      const setGap = waveGroupEnv < 0.48 ? 1.08 : 0.78;
      const overlap = setGap + Math.random() * 0.28 - wi * 0.16;
      this.nextWaveAt = now + duration * Math.max(0.52, overlap);
    }

    if (wi > 0.48 && waveVar !== 'c' && now >= this.nextSecondaryWaveAt) {
      const duration = 5.8 + Math.random() * 4.2;
      const panStart = (Math.random() - 0.5) * 0.8;
      this.activeWaves.push({
        startTime: now,
        duration,
        peakRatio: 0.29 + Math.random() * 0.08,
        amplitude: 0.38 + wi * 0.42 * Math.random(),
        panStart,
        panEnd: Math.max(-0.65, Math.min(0.65, panStart + (Math.random() - 0.5) * 0.55)),
        plunged: false,
      });
      this.nextSecondaryWaveAt = now + (12 - wi * 5.8) + Math.random() * 7.5;
    }

    let totalSwell = 0;
    let totalCrestWall = 0;
    let totalBackwash = 0;
    let weightedPan = 0;
    let panWeight = 0;
    let primaryPhase = 0;

    this.activeWaves = this.activeWaves.filter((wave) => now < wave.startTime + wave.duration);
    for (let i = 0; i < this.activeWaves.length; i++) {
      const w = this.activeWaves[i];
      const u = Math.max(0, Math.min(1, (now - w.startTime) / w.duration));
      if (i === this.activeWaves.length - 1) primaryPhase = u;

      // Asymmetric Stokes/bore wave envelope: steep pitched-forward rise, slow decaying run-up
      let swellEnv: number;
      if (u < w.peakRatio) {
        const rise = u / w.peakRatio;
        swellEnv = Math.pow(Math.sin(rise * Math.PI * 0.5), 1.85);
      } else {
        const fall = (u - w.peakRatio) / (1 - w.peakRatio);
        swellEnv = Math.pow(Math.cos(fall * Math.PI * 0.5), 1.35);
      }

      const amp = swellEnv * w.amplitude;
      totalSwell += amp;

      // Lateral peel position progresses across stereo as the crest breaks
      const peelProgress = Math.max(0, Math.min(1, (u - w.peakRatio * 0.55) / 0.48));
      const curPan = w.panStart + (w.panEnd - w.panStart) * peelProgress;
      weightedPan += curPan * amp;
      panWeight += amp;

      // Layer 3: Plunging Crash & Air-Tube Thump triggered once near crest collapse
      if (
        !w.plunged &&
        wavesCfg.enabled &&
        waveVar !== 'c' &&
        u >= w.peakRatio * 0.8 &&
        w.amplitude * (0.45 + wi * 0.75) > (waveVar === 'b' ? 0.52 : 0.36)
      ) {
        w.plunged = true;
        this.spawnPlungingWaveCrash(now, w, wi, waveVar);
      }

      // Layer 4: Threshold-gated Turbulent Surf Wall (sharp onset at break, 2-4s turbulent wash)
      if (u >= w.peakRatio * 0.65) {
        const breakU = (u - w.peakRatio * 0.65) / (1 - w.peakRatio * 0.65);
        const wallEnv =
          breakU < 0.16
            ? Math.sin((breakU / 0.16) * Math.PI * 0.5)
            : Math.pow(Math.cos(((breakU - 0.16) / 0.84) * Math.PI * 0.5), 1.5);
        totalCrestWall += wallEnv * w.amplitude;
      }

      // Layer 5: Phase-lagged Swash & Velvet Foam Fizz (1.0-1.8s behind crest, lingers as foam drains)
      const lagStart = Math.min(0.75, w.peakRatio + 1.15 / Math.max(4.5, w.duration));
      if (u > lagStart) {
        const bwU = (u - lagStart) / (1 - lagStart);
        const swashEnv = Math.sin(bwU * Math.PI) * Math.pow(1 - bwU, 0.42);
        totalBackwash += swashEnv * w.amplitude;
      }
    }

    const waveEnergy = Math.min(1.22, totalSwell);
    const crestWallEnergy = Math.min(1.18, totalCrestWall);
    const backwashEnergy = Math.min(1.15, totalBackwash);
    const avgPan = panWeight > 0.01 ? weightedPan / panWeight : 0;

    this.telemetry.wavePhase = primaryPhase;
    this.telemetry.waveEnergy = Math.min(1, waveEnergy);
    this.telemetry.backwashEnergy = Math.min(1, backwashEnergy);

    if (this.wavesNodes && wavesCfg.enabled) {
      // Layer 1: Deep Ocean Floor Bed with slow infragravity modulation
      const bedFloor = (waveVar === 'c' ? 0.09 : 0.07) + wi * 0.14;
      this.wavesNodes.baseBedGain.gain.setTargetAtTime(bedFloor * infragravity, now, 0.35);

      // Layer 2: Far-Field Rolling Swells (gentle low-Q movement, never sweeping high)
      let swellGainTarget = 0.06 + Math.pow(waveEnergy, 1.2) * (0.38 + wi * 0.42);
      let swellFreqTarget = 115 + waveEnergy * (115 + wi * 165);

      // Layer 4: Deane-Stokes Hinze-Scale Surf Wall (stays in 1.7-3.6kHz knee instead of sweeping like wind!)
      let crestGainTarget = 0.012 + Math.pow(crestWallEnergy, 1.35) * (0.24 + wi * 0.44);
      let crestFreqTarget = 1750 + crestWallEnergy * (950 + wi * 1250);

      // Layer 5: Smooth silky Velvet Foam shimmer strictly phase-lagged on receding swash
      let foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.04), 1.15) * (0.065 + wi * 0.085);
      let sprayGainTarget = Math.pow(Math.max(0, crestWallEnergy - 0.3), 1.6) * (0.014 + wi * 0.055);

      if (waveVar === 'b') {
        // Spilling Beach: smoother extended surf wall, lush velvety shoreline foam
        swellGainTarget = 0.07 + Math.pow(waveEnergy, 1.15) * (0.34 + wi * 0.36);
        swellFreqTarget = 110 + waveEnergy * (100 + wi * 140);
        crestGainTarget = 0.016 + Math.pow(crestWallEnergy, 1.25) * (0.22 + wi * 0.38);
        crestFreqTarget = 1550 + crestWallEnergy * (850 + wi * 1150);
        foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.03), 1.1) * (0.08 + wi * 0.095);
      } else if (waveVar === 'c') {
        // Original Surf (comparison baseline with flat-foam anti-wind cleanup)
        const washDrive = Math.min(1.15, waveEnergy * 0.4 + backwashEnergy * 0.8);
        swellGainTarget = 0.09 + waveEnergy * (0.45 + wi * 0.44);
        swellFreqTarget = 100 + waveEnergy * (115 + wi * 150);
        crestGainTarget = 0.015 + Math.pow(washDrive, 1.4) * (0.28 + wi * 0.44);
        crestFreqTarget = 420 + washDrive * (1200 + wi * 1850);
        foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.06), 1.3) * (0.035 + wi * 0.05);
        sprayGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.08), 1.35) * (0.05 + wi * 0.13);
      }

      this.wavesNodes.swellGain.gain.setTargetAtTime(swellGainTarget, now, 0.16);
      this.wavesNodes.swellFilter.frequency.setTargetAtTime(swellFreqTarget, now, 0.2);
      this.wavesNodes.crestGain.gain.setTargetAtTime(crestGainTarget, now, 0.12);
      this.wavesNodes.crestFilter.frequency.setTargetAtTime(crestFreqTarget, now, 0.18);
      this.wavesNodes.foamGain.gain.setTargetAtTime(foamGainTarget, now, 0.14);
      this.wavesNodes.sprayGain.gain.setTargetAtTime(sprayGainTarget, now, 0.14);
      this.wavesNodes.panner.pan.setTargetAtTime(Math.max(-0.62, Math.min(0.62, avgPan)), now, 0.22);

      // Keep foam density above 1554 pps smoothness threshold so velvet noise stays silky, never static-like
      const foamPps = 1750 + backwashEnergy * 480 + wi * 480;
      const waveBubDrive = Math.min(1, crestWallEnergy * 0.65 + backwashEnergy * 0.55);
      const waveBubRate = waveVar === 'c' ? 3 : 5 + waveBubDrive * (14 + wi * 36);
      const waveBubGain = waveVar === 'c' ? 0.05 : 0.12 + waveBubDrive * (0.28 + wi * 0.3);
      this.setWorkletParam('foamDensity', foamPps, now, 0.2);
      this.setWorkletParam('waveBubbleRate', waveBubRate, now, 0.16);
      this.setWorkletParam('waveBubbleGain', waveBubGain, now, 0.16);

      // Sub-Bass Priority Arbiter: duck surf sub-bass 3.5-4.5 dB during close thunder peaks
      const subDuckTarget = now < this.thunderDuckUntil ? 0.61 : 1.0;
      const subDuckTau = now < this.thunderDuckUntil ? 0.025 : 0.52;
      this.wavesNodes.subDuckGain.gain.setTargetAtTime(subDuckTarget, now, subDuckTau);
    } else {
      this.setWorkletParam('waveBubbleRate', 0, now, 0.12);
      this.setWorkletParam('waveBubbleGain', 0, now, 0.12);
    }

    // Flush queued sample-timed messages for the actors AudioWorklet (syllables, flock answers, audition bells)
    if (this.actorsWorklet && this.pendingActorMessages.length > 0) {
      const remaining: ScheduledActorMessage[] = [];
      for (let i = 0; i < this.pendingActorMessages.length; i++) {
        const item = this.pendingActorMessages[i];
        if (item.at <= now + 0.055) {
          this.actorsWorklet.port.postMessage(item.msg);
        } else {
          remaining.push(item);
        }
      }
      this.pendingActorMessages = remaining;
    }

    // 2. Coastal Wind (Selfridge/Farnell/Corcos AudioWorklet + non-repeating OU visual telemetry)
    const windCfg = this.mix.wind;
    const windI = windCfg.intensity / 100;
    const windCurve = Math.pow(windI, 1.35);
    const windVar: LayerVariant = windCfg.variant || 'a';
    const windVarIdx = windVar === 'b' ? 1 : windVar === 'c' ? 2 : 0;

    // Non-repeating Ornstein-Uhlenbeck visual gust telemetry for sky/canvas responsiveness
    const ouTarget = 0.25 + windI * 0.55;
    const ouNoise = (Math.random() + Math.random() - 1.0) * (0.045 + windI * 0.09);
    this.visualGustOu += 0.045 * (ouTarget - this.visualGustOu) + ouNoise;
    this.visualGustOu = Math.max(0.02, Math.min(1.0, this.visualGustOu));
    const gustShaped = this.visualGustOu;
    this.telemetry.gustEnergy = gustShaped * (0.12 + windI * 0.88);

    // Dynamic -2.6 dB ambient wind duck during active foghorn blasts (Section 7 coexistence rule)
    const windDuckTarget = now < this.foghornActiveUntil ? 0.74 : 1.0;
    this.setActorsParam('windEnabled', windCfg.enabled && windCfg.level > 0 ? 1 : 0, now, 0.05);
    this.setActorsParam('windIntensity', windI, now, 0.18);
    this.setActorsParam('windVariant', windVarIdx, now, 0.05);
    this.setActorsParam('windDuck', windDuckTarget, now, 0.14);

    if (
      !this.actorsWorklet &&
      this.windNodes &&
      windCfg.enabled &&
      this.windNodes.lowFilter &&
      this.windNodes.lowGain &&
      this.windNodes.midFilter &&
      this.windNodes.midGain &&
      this.windNodes.whistleFilter &&
      this.windNodes.whistleGain &&
      this.windNodes.panner
    ) {
      let lowFreq = 95 + windI * 195 + gustShaped * (22 + windI * 250);
      let midFreq = 220 + windI * 440 + gustShaped * (45 + windI * 525);
      let whistleFreq = 500 + windI * 460 + gustShaped * (140 + windI * 310);
      const lowQ = 0.7 + windI * 0.85;
      const midQ = 0.85 + windI * 1.55;

      let lowG =
        (0.045 + windCurve * 0.22 + gustShaped * (0.045 + Math.pow(windI, 1.15) * 0.72)) *
        windDuckTarget;
      let midG =
        (0.012 + windCurve * 0.11 + gustShaped * (0.02 + Math.pow(windI, 1.2) * 0.54)) *
        windDuckTarget;
      let whistleG = Math.max(0, windI - 0.32) * Math.pow(gustShaped, 1.9) * 0.22;

      if (windVar === 'b') {
        lowFreq *= 1.18;
        midFreq = 460 + windI * 940 + gustShaped * (90 + windI * 810);
        midG *= 1.25;
        lowG *= 0.62;
        whistleG *= 0.45;
      } else if (windVar === 'c') {
        lowFreq = 72 + windI * 118 + gustShaped * (18 + windI * 150);
        midFreq = 155 + windI * 225 + gustShaped * (28 + windI * 140);
        lowG *= 1.25;
        midG *= 0.5;
        whistleG = 0.0001;
      }

      const windPan = (0.12 + windI * 0.28) * Math.sin(t * 0.147 + 0.8);
      this.windNodes.lowFilter.frequency.setTargetAtTime(lowFreq, now, 0.22);
      this.windNodes.lowFilter.Q.setTargetAtTime(lowQ, now, 0.25);
      this.windNodes.lowGain.gain.setTargetAtTime(lowG, now, 0.22);
      this.windNodes.midFilter.frequency.setTargetAtTime(midFreq, now, 0.2);
      this.windNodes.midFilter.Q.setTargetAtTime(midQ, now, 0.25);
      this.windNodes.midGain.gain.setTargetAtTime(midG, now, 0.2);
      this.windNodes.whistleFilter.frequency.setTargetAtTime(whistleFreq, now, 0.18);
      this.windNodes.whistleGain.gain.setTargetAtTime(whistleG, now, 0.2);
      this.windNodes.panner.pan.setTargetAtTime(windPan, now, 0.4);
    }

    // 3. 3-Layer Physically Grounded Coastal Rain (A: Open Shower, B: Canopy Foliage, C: Wood Deck)
    const rainCfg = this.mix.rain;
    const rainI = rainCfg.intensity / 100;
    const rainVar: LayerVariant = rainCfg.variant || 'a';
    const windSuppress = windCfg.enabled ? (windCfg.level / 100) * windI : 0;

    if (this.rainNodes && rainCfg.enabled && rainCfg.level > 0) {
      const squallMod =
        0.84 + 0.16 * (0.5 + 0.3 * Math.sin(t * 0.173) + 0.2 * Math.sin(t * 0.419 + 2.1));
      const gustCoupling = 1 + this.telemetry.gustEnergy * rainI * 0.24;

      // Layer 1: Continuous far-field diffuse sheet (always steady, never drops out at low intensity)
      const sheetScale = rainVar === 'c' ? 0.7 : rainVar === 'b' ? 0.92 : 1.0;
      const sheetLevel = (0.18 + Math.pow(rainI, 1.05) * 0.54) * squallMod * gustCoupling * sheetScale;
      this.rainNodes.sheetGain.gain.setTargetAtTime(sheetLevel, now, 0.22);

      // Layer 2: Mid-field Hansen Sparse Grit "Boiling" Anti-Wind Bridge
      const boilScale = rainVar === 'b' ? 1.12 : rainVar === 'c' ? 0.65 : 1.0;
      const boilLevel = (0.16 + Math.pow(rainI, 0.95) * 0.46) * squallMod * boilScale;
      this.rainNodes.boilingGain.gain.setTargetAtTime(boilLevel, now, 0.18);
      this.setWorkletParam('rainSparseRate', 130 + Math.pow(rainI, 1.15) * 640, now, 0.18);
      this.setWorkletParam('rainGrit', 0.52 + rainI * 0.12, now, 0.2);

      // Layer 3: Controlled foreground rain surface impacts (clean node budget, zero puddle blops)
      const targetRate =
        rainVar === 'b'
          ? 7 + rainI * 18
          : rainVar === 'c'
            ? 9 + rainI * 24
            : 6 + rainI * 16;
      const expectedInTick = targetRate * 0.05;
      const wholeDrops = Math.floor(expectedInTick);
      const fracDrop = Math.random() < expectedInTick - wholeDrops ? 1 : 0;
      const count = Math.min(2, wholeDrops + fracDrop);
      for (let d = 0; d < count; d++) {
        this.spawnRainSurfaceImpact(now + Math.random() * 0.046, rainI, rainVar);
      }
    }

    // 3b. Dedicated Rain Puddles Layer (A: Tide Pool, B: Deep Puddles, C: Eaves & Drips)
    const puddlesCfg = this.mix.puddles;
    const puddlesI = puddlesCfg.intensity / 100;
    const puddlesVar: LayerVariant = puddlesCfg.variant || 'a';

    if (this.puddlesNodes && puddlesCfg.enabled && puddlesCfg.level > 0) {
      const bubRate =
        puddlesVar === 'b'
          ? 12 + Math.pow(puddlesI, 1.05) * 58
          : puddlesVar === 'c'
            ? 7 + Math.pow(puddlesI, 1.05) * 34
            : 16 + Math.pow(puddlesI, 1.1) * 76;
      const bubGain =
        puddlesVar === 'b'
          ? 0.62 + puddlesI * 0.48
          : puddlesVar === 'c'
            ? 0.34 + puddlesI * 0.34
            : 0.56 + puddlesI * 0.52;
      const sizeProfile =
        puddlesVar === 'b'
          ? Math.min(1, 0.42 + puddlesI * 0.58)
          : puddlesVar === 'c'
            ? Math.min(1, 0.28 + puddlesI * 0.56)
            : puddlesI;

      this.setWorkletParam('rainBubbleRate', bubRate, now, 0.16);
      this.setWorkletParam('rainBubbleGain', bubGain, now, 0.16);
      this.setWorkletParam('rainIntensity', sizeProfile, now, 0.2);
      this.setWorkletParam('windSuppress', windSuppress, now, 0.25);

      const dropRate =
        puddlesVar === 'b'
          ? 5 + puddlesI * 13
          : puddlesVar === 'c'
            ? 3.5 + puddlesI * 11
            : 7 + puddlesI * 18;
      const expectedDrops = dropRate * 0.05;
      const wholeDrops = Math.floor(expectedDrops);
      const fracDrop = Math.random() < expectedDrops - wholeDrops ? 1 : 0;
      const count = Math.min(2, wholeDrops + fracDrop);
      for (let d = 0; d < count; d++) {
        this.spawnPuddleDrop(now + Math.random() * 0.046, puddlesI, puddlesVar);
      }
    } else {
      this.setWorkletParam('rainBubbleRate', 0, now, 0.12);
      this.setWorkletParam('rainBubbleGain', 0, now, 0.12);
    }

    // 4. 4-Phase Hydraulic Swash-Locked Shoreline Gravel (Conan ARMA + Cook PhISM + Thorne D^-0.9)
    const gravelCfg = this.mix.gravel;
    const gravelI = gravelCfg.intensity / 100;
    const gravelVar: LayerVariant = gravelCfg.variant || 'a';
    const gravelVarIdx = gravelVar === 'b' ? 1 : gravelVar === 'c' ? 2 : 0;

    if (gravelCfg.enabled && gravelCfg.level > 0) {
      let swashVel = 0;
      let swashDepth = 0.45;
      let swashPhase = 0.5;

      if (wavesCfg.enabled && this.activeWaves.length > 0) {
        // Derive signed shore-normal velocity v(t) in [-1,+1], water depth h(t) in [0,1], and phase phi
        const leadWave = this.activeWaves[this.activeWaves.length - 1];
        const u = Math.max(0, Math.min(1, (now - leadWave.startTime) / leadWave.duration));
        const lagStart = Math.min(0.68, leadWave.peakRatio + 1.05 / Math.max(4.5, leadWave.duration));

        if (u < leadWave.peakRatio * 0.55) {
          // Phase 1: Breaking Bore (high water depth muffles clicks)
          const p = u / Math.max(0.05, leadWave.peakRatio * 0.55);
          swashPhase = p * 0.2;
          swashVel = Math.min(1, (0.35 + p * 0.65) * leadWave.amplitude);
          swashDepth = 0.78 + p * 0.22;
        } else if (u < leadWave.peakRatio * 1.15) {
          // Phase 2: Submerged Uprush (decelerating positive velocity, infiltrating depth)
          const p =
            (u - leadWave.peakRatio * 0.55) /
            Math.max(0.05, leadWave.peakRatio * 0.6);
          swashPhase = 0.2 + p * 0.25;
          swashVel = Math.max(0.05, (1 - p) * 0.75 * leadWave.amplitude);
          swashDepth = 0.68 - p * 0.42;
        } else if (u < lagStart) {
          // Phase 3: Runup Apex (brief natural quiet breath as water reverses & drains through bed)
          const p = (u - leadWave.peakRatio * 1.15) / Math.max(0.04, lagStart - leadWave.peakRatio * 1.15);
          swashPhase = 0.45 + p * 0.1;
          swashVel = (0.5 - p) * 0.08;
          swashDepth = 0.26 * (1 - p * 0.65);
        } else {
          // Phase 4: Exposed Backwash Drag (peak shingle prominence, thinning sheet exposes wet stones)
          const bwU = (u - lagStart) / Math.max(0.05, 1 - lagStart);
          swashPhase = 0.55 + bwU * 0.42;
          const bwProfile = Math.sin(bwU * Math.PI) * Math.pow(1 - bwU, 0.32);
          swashVel = -Math.min(1, bwProfile * (0.78 + Math.max(backwashEnergy, leadWave.amplitude) * 0.42));
          swashDepth = Math.max(0.04, 0.22 * (1 - bwU * 0.82));
        }
      } else {
        // Synthetic natural 9.4 s tidal swash cycle when Ocean Waves is muted
        const cycle = (t / 9.4) % 1;
        swashPhase = cycle;
        if (cycle < 0.2) {
          swashVel = 0.5 + (cycle / 0.2) * 0.4;
          swashDepth = 0.85;
        } else if (cycle < 0.45) {
          const p = (cycle - 0.2) / 0.25;
          swashVel = (1 - p) * 0.65;
          swashDepth = 0.65 - p * 0.4;
        } else if (cycle < 0.55) {
          swashVel = 0;
          swashDepth = 0.18;
        } else {
          const p = (cycle - 0.55) / 0.45;
          swashVel = -Math.sin(p * Math.PI) * 0.82;
          swashDepth = Math.max(0.05, 0.2 * (1 - p * 0.78));
        }
      }

      this.setActorsParam('gravelEnabled', 1, now, 0.05);
      this.setActorsParam('gravelIntensity', gravelI, now, 0.16);
      this.setActorsParam('gravelVariant', gravelVarIdx, now, 0.04);
      this.setActorsParam('swashVel', swashVel, now, 0.08);
      this.setActorsParam('swashDepth', swashDepth, now, 0.1);
      this.setActorsParam('swashPhase', swashPhase, now, 0.08);

      // Fallback when AudioWorklet is unavailable
      if (!this.actorsWorklet && this.gravelNodes?.shingleGain && this.gravelNodes?.rattleGain) {
        const drive = wavesCfg.enabled
          ? backwashEnergy
          : Math.max(0, -swashVel);
        const shingleMult = gravelVar === 'b' ? 0.92 : gravelVar === 'c' ? 1.15 : 1.05;
        const rattleMult = gravelVar === 'b' ? 1.05 : gravelVar === 'c' ? 1.4 : 0.78;
        const shingleTarget = (0.008 + Math.pow(drive, 1.3) * (0.14 + gravelI * 0.34)) * shingleMult;
        const rattleTarget = (0.008 + Math.pow(drive, 1.45) * (0.12 + gravelI * 0.3)) * rattleMult;
        this.gravelNodes.shingleGain.gain.setTargetAtTime(shingleTarget, now, 0.12);
        this.gravelNodes.rattleGain.gain.setTargetAtTime(rattleTarget, now, 0.12);

        if (drive > 0.18 && now >= this.nextGravelClusterAt) {
          this.spawnPebbleCluster(now, gravelI, drive, gravelVar);
          const gapBase = gravelVar === 'b' ? 0.29 : gravelVar === 'c' ? 0.36 : 0.26;
          const gap = (gapBase - gravelI * 0.17) * (0.5 + Math.random() * 1.1);
          this.nextGravelClusterAt = now + Math.max(0.055, gap);
        }
      }
    } else {
      this.setActorsParam('gravelEnabled', 0, now, 0.06);
    }

    // 5. Thunder (4-Stage Fineberg-Walters-Reiss + 3D Tortuous Channel)
    const thunderCfg = this.mix.thunder;
    if (thunderCfg.enabled && thunderCfg.level > 0 && now >= this.nextThunderAt) {
      this.spawnThunderEvent(now);
      const ti = thunderCfg.intensity / 100;
      const minGap = 24 - ti * 17.5;
      const maxGap = 48 - ti * 31;
      this.nextThunderAt = now + minGap + Math.random() * Math.max(4, maxGap - minGap);
    }

    // 6. Seagulls (Mindlin RK4 Syrinx + Weibull-Hawkes Call-and-Response + Cross-Source Refractory)
    const birdsCfg = this.mix.birds;
    this.setActorsParam('birdsEnabled', birdsCfg.enabled && birdsCfg.level > 0 ? 1 : 0, now, 0.05);
    if (birdsCfg.enabled && birdsCfg.level > 0 && now >= this.nextBirdAt) {
      if (now < this.gullSilentUntil) {
        // Cross-source refractory rule: quiet after loud thunderclap
        this.nextBirdAt = this.gullSilentUntil + 1.5 + Math.random() * 4.0;
      } else if (now < this.foghornActiveUntil) {
        // Defer close gull calls 4-5 s during active foghorn blasts
        this.nextBirdAt = this.foghornActiveUntil + 2.5 + Math.random() * 2.8;
      } else {
        this.spawnCoastalBirdEvent(now, false);
        const bi = birdsCfg.intensity / 100;
        // Underdispersed Weibull renewal interval (k = 1.8) + bout refractory pacing
        const meanInterval = bi > 0.72 ? 24 + (bi - 0.72) * 32 : 28 - bi * 14;
        const uRand = Math.max(0.04, Math.min(0.98, Math.random()));
        const weibullWait = meanInterval * Math.pow(-Math.log(1 - uRand), 1 / 1.8);
        this.nextBirdAt = now + Math.max(10.5, Math.min(54, weibullWait));
      }
    }

    // 7. Pneumatic Foghorns (USCG/COLREG Cadences) & Cast-Bronze Harbor Bell Buoy (4-Tapper Roll ODE)
    const fogCfg = this.mix.foghorn;
    if (fogCfg.enabled && fogCfg.level > 0) {
      const fi = fogCfg.intensity / 100;
      const fogVar: LayerVariant = fogCfg.variant || 'a';
      const fogVarIdx = fogVar === 'b' ? 1 : fogVar === 'c' ? 2 : 0;
      const seaSwellDrive = wavesCfg.enabled
        ? Math.min(1, 0.16 + wi * 0.48 + waveEnergy * 0.42)
        : 0.2 + fi * 0.56;

      this.setActorsParam('bellEnabled', 1, now, 0.06);
      this.setActorsParam('bellIntensity', fi, now, 0.18);
      this.setActorsParam('bellVariant', fogVarIdx, now, 0.05);
      this.setActorsParam('seaSwell', seaSwellDrive, now, 0.2);

      if (now >= this.nextFoghornAt) {
        if (fogVar === 'a') {
          // Authentic USCG Group-2 Coastal Lighthouse Cadence: 2.3s blast - 2.1s silent - 2.3s blast - ~24s silent
          this.spawnFoghornEvent(now, fi, fogVar, 2.35);
          if (this.foghornGroupStep === 0) {
            this.foghornGroupStep = 1;
            this.nextFoghornAt = now + 4.45;
          } else {
            this.foghornGroupStep = 0;
            this.nextFoghornAt = now + (28 - fi * 10) + Math.random() * 6;
          }
        } else if (fogVar === 'b') {
          // Authentic COLREG Rule 35 Vessel Underway / Restricted in Fog (prolonged 4.4s + optional 2 short 1.1s)
          if (this.foghornGroupStep === 0) {
            this.spawnFoghornEvent(now, fi, fogVar, 4.3);
            if (fi > 0.48 && Math.random() < 0.6) {
              this.foghornGroupStep = 1;
              this.nextFoghornAt = now + 5.7;
            } else {
              this.nextFoghornAt = now + (36 - fi * 13) + Math.random() * 12;
            }
          } else if (this.foghornGroupStep === 1) {
            this.spawnFoghornEvent(now, fi, fogVar, 1.15);
            this.foghornGroupStep = 2;
            this.nextFoghornAt = now + 2.3;
          } else {
            this.spawnFoghornEvent(now, fi, fogVar, 1.15);
            this.foghornGroupStep = 0;
            this.nextFoghornAt = now + (38 - fi * 14) + Math.random() * 14;
          }
        } else {
          // Variant C: Single-blast offshore headland / steam chime (15-38 s coastal cycle)
          this.foghornGroupStep = 0;
          this.spawnFoghornEvent(now, fi, fogVar, 3.0 + Math.random() * 0.9);
          this.nextFoghornAt = now + (26 - fi * 10) + Math.random() * 12;
        }
      }

      // Fallback bell timer only when off-thread 200 Hz 4-tapper roll ODE worklet is unavailable
      if (!this.actorsWorklet && now >= this.nextBellAt) {
        this.spawnHarborBellEvent(now, fi, fogVar);
        const minGap = 7.5 - fi * 3.8;
        const maxGap = 16 - fi * 7.5;
        this.nextBellAt = now + minGap + Math.random() * Math.max(2.5, maxGap - minGap);
      }
    } else {
      this.setActorsParam('bellEnabled', 0, now, 0.08);
    }
  }

  /**
   * Layer 3 of the 6-Layer Hydro-Acoustic Ocean Wave Engine:
   * Synthesizes plunging air-tube organ-pipe resonance (48-78Hz), falling-lip water slam (~100Hz),
   * and Deane-Stokes cavity-collapse bubble plume burst (~300Hz) with +/-8 dB natural variation.
   */
  private spawnPlungingWaveCrash(
    time: number,
    wave: WaveEventState,
    intensity: number,
    variant: LayerVariant,
  ): void {
    if (!this.ctx || !this.wavesNodes || !this.brownBufferA || !this.pinkBufferA) return;
    const ctx = this.ctx;
    const isSpilling = variant === 'b';
    const powerVar = 0.52 + Math.random() * 0.85; // Natural +/-8 dB crash-to-crash variation
    const strength = Math.min(1.25, wave.amplitude * (0.35 + intensity * 0.75) * powerVar);

    const panner = ctx.createStereoPanner();
    panner.pan.setValueAtTime(wave.panStart, time);
    panner.pan.linearRampToValueAtTime(wave.panEnd, time + 1.5 + Math.random() * 1.1);
    panner.connect(this.wavesNodes.outGain);

    // 1. Sub-bass Air-Tube Organ-Pipe Burst (48-78Hz resonance + <260Hz water mass thump)
    const subSrc = ctx.createBufferSource();
    subSrc.buffer = this.brownBufferA;
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass';
    subLp.frequency.value = 220 + intensity * 90;
    subLp.Q.value = 0.6;

    const tubePeak = ctx.createBiquadFilter();
    tubePeak.type = 'peaking';
    tubePeak.frequency.value = 50 + Math.random() * 28; // Closed-end air-tube organ pipe (50-78 Hz)
    tubePeak.Q.value = 1.8;
    tubePeak.gain.value = isSpilling ? 3.0 : 5.5;

    const lipPeak = ctx.createBiquadFilter();
    lipPeak.type = 'peaking';
    lipPeak.frequency.value = 96 + Math.random() * 20; // Falling-lip sea-surface impact (~100 Hz)
    lipPeak.Q.value = 1.4;
    lipPeak.gain.value = isSpilling ? 1.8 : 3.5;

    const subGain = ctx.createGain();
    const subDur = (isSpilling ? 1.1 : 0.75) + Math.random() * 0.55;
    const subPeakAmp = strength * (isSpilling ? 0.2 : 0.34);
    subGain.gain.setValueAtTime(0.0001, time);
    subGain.gain.linearRampToValueAtTime(subPeakAmp, time + (isSpilling ? 0.22 : 0.11));
    subGain.gain.exponentialRampToValueAtTime(0.0001, time + subDur);

    subSrc.connect(subLp);
    subLp.connect(tubePeak);
    tubePeak.connect(lipPeak);
    lipPeak.connect(subGain);
    subGain.connect(panner);
    subSrc.onended = () => {
      subSrc.disconnect();
      subLp.disconnect();
      tubePeak.disconnect();
      lipPeak.disconnect();
      subGain.disconnect();
    };
    subSrc.start(time, Math.random() * 9, subDur + 0.08);

    // 2. Deane-Stokes ~300 Hz Cavity-Collapse Bubble Plume Burst (appears right after impact)
    const cavOnset = time + 0.08;
    const cavSrc = ctx.createBufferSource();
    cavSrc.buffer = this.pinkBufferA;
    const cavBp = ctx.createBiquadFilter();
    cavBp.type = 'bandpass';
    cavBp.frequency.value = 265 + Math.random() * 85;
    cavBp.Q.value = 0.88; // Low-Q broad bubble cloud roar, never whistly
    const cavGain = ctx.createGain();
    const cavDur = 0.95 + Math.random() * 0.85;
    const cavPeakAmp = strength * (isSpilling ? 0.19 : 0.25);
    cavGain.gain.setValueAtTime(0.0001, cavOnset);
    cavGain.gain.linearRampToValueAtTime(cavPeakAmp, cavOnset + 0.16);
    cavGain.gain.exponentialRampToValueAtTime(0.0001, cavOnset + cavDur);

    cavSrc.connect(cavBp);
    cavBp.connect(cavGain);
    cavGain.connect(panner);
    cavSrc.onended = () => {
      cavSrc.disconnect();
      cavBp.disconnect();
      cavGain.disconnect();
      panner.disconnect();
    };
    cavSrc.start(cavOnset, Math.random() * 7, cavDur + 0.08);
  }

  /**
   * Layer 3 of the 4-Layer Physical Rain Engine:
   * Surface-material-aware foreground droplet impacts (Water Puddles, Broadleaf Canopy, Farnell Wood Deck).
   */
  private spawnRainSurfaceImpact(time: number, intensity: number, variant: LayerVariant): void {
    if (!this.ctx || !this.rainNodes || !this.whiteBuffer) return;
    const ctx = this.ctx;
    const pan = (Math.random() - 0.5) * 1.55;

    // Variant C: Wood Deck & Shelter -> excite persistent Farnell 5-band wood modal resonator bank
    if (variant === 'c') {
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const tapGain = ctx.createGain();
      const peak = (0.09 + Math.random() * 0.16) * (0.7 + intensity * 0.45);
      tapGain.gain.setValueAtTime(0.0001, time);
      tapGain.gain.linearRampToValueAtTime(peak, time + 0.0015);
      tapGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.007 + Math.random() * 0.006);

      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      src.connect(tapGain);
      tapGain.connect(panner);
      panner.connect(this.rainNodes.woodInput);
      src.onended = () => {
        src.disconnect();
        tapGain.disconnect();
        panner.disconnect();
      };
      src.start(time, Math.random() * 6, 0.02);
      return;
    }

    // Variant B: Broadleaf Canopy & Foliage -> crisp leaf flutter taps + coalesced heavy runoff drips
    if (variant === 'b') {
      const isHeavyDrip = Math.random() < 0.24;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      const g = ctx.createGain();
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;

      src.onended = () => {
        src.disconnect();
        bp.disconnect();
        g.disconnect();
        panner.disconnect();
      };

      if (isHeavyDrip) {
        // Coalesced heavy canopy runoff edge drop: duller 360-860Hz organic thud
        bp.frequency.value = 360 + Math.random() * 500;
        bp.Q.value = 3.2;
        const dur = 0.032 + Math.random() * 0.025;
        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime(0.085 + Math.random() * 0.08, time + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
        src.connect(bp);
        bp.connect(g);
        g.connect(panner);
        panner.connect(this.rainNodes.outGain);
        src.start(time, Math.random() * 6, dur + 0.01);
      } else {
        // Crisp leaf tap (2.2-6.8kHz)
        bp.frequency.value = 2200 + Math.random() * 4600;
        bp.Q.value = 2.4;
        const dur = 0.012 + Math.random() * 0.014;
        g.gain.setValueAtTime(0.0001, time);
        g.gain.linearRampToValueAtTime((0.035 + Math.random() * 0.05) * (0.8 + intensity * 0.35), time + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
        src.connect(bp);
        bp.connect(g);
        g.connect(panner);
        panner.connect(this.rainNodes.outGain);
        src.start(time, Math.random() * 6, dur + 0.01);
      }
      return;
    }

    // Variant A: Open Shower -> neutral coastal rainfall patter over wet ground/stone (no puddle blops)
    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850 + Math.random() * 3400;
    bp.Q.value = 1.6 + Math.random() * 1.3;

    const g = ctx.createGain();
    const dur = 0.01 + Math.random() * 0.016;
    const peak = (0.032 + Math.random() * 0.048) * (0.95 - intensity * 0.15);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.0018);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    src.connect(bp);
    bp.connect(g);
    g.connect(panner);
    panner.connect(this.rainNodes.outGain);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      g.disconnect();
      panner.disconnect();
    };
    src.start(time, Math.random() * 6, dur + 0.01);
  }

  /**
   * Dedicated Foreground Rain Puddle Droplet Synthesizer:
   * - Variant A (Tide Pool): crisp resonant standing-water bandpass plinks
   * - Variant B (Deep Puddles): hollow rising-pitch Minnaert water blops
   * - Variant C (Eaves & Drips): prominent heavy hanging drops splashing into shallow water
   */
  private spawnPuddleDrop(time: number, intensity: number, variant: LayerVariant): void {
    if (!this.ctx || !this.puddlesNodes || !this.whiteBuffer) return;
    const ctx = this.ctx;
    const pan = (Math.random() - 0.5) * 1.6;

    if (variant === 'b' || variant === 'c') {
      const isEaves = variant === 'c';
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(this.puddlesNodes.outGain);

      // Rising-pitch Minnaert cavity blop oscillator
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const fStart = isEaves
        ? 760 + Math.random() * 1150
        : 440 + Math.random() * 680;
      const dur = isEaves
        ? 0.036 + Math.random() * 0.038
        : 0.028 + Math.random() * 0.036;
      const riseRatio = isEaves ? 1.32 + Math.random() * 0.12 : 1.2 + Math.random() * 0.14;
      osc.frequency.setValueAtTime(fStart, time);
      osc.frequency.exponentialRampToValueAtTime(fStart * riseRatio, time + dur);

      const g = ctx.createGain();
      const peak = (isEaves ? 0.075 + Math.random() * 0.095 : 0.052 + Math.random() * 0.068) *
        (1.05 - intensity * 0.18);
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(peak, time + 0.0025);
      g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

      osc.connect(g);
      g.connect(panner);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
        panner.disconnect();
      };
      osc.start(time);
      osc.stop(time + dur + 0.006);

      // Crisp dipole surface snap right at drop entry for Eaves & Drips
      if (isEaves) {
        const clickSrc = ctx.createBufferSource();
        clickSrc.buffer = this.whiteBuffer;
        const clickBp = ctx.createBiquadFilter();
        clickBp.type = 'bandpass';
        clickBp.frequency.value = 2200 + Math.random() * 2600;
        clickBp.Q.value = 3.2;
        const clickG = ctx.createGain();
        clickG.gain.setValueAtTime(0.0001, time);
        clickG.gain.linearRampToValueAtTime(peak * 0.85, time + 0.0012);
        clickG.gain.exponentialRampToValueAtTime(0.0001, time + 0.011);

        clickSrc.connect(clickBp);
        clickBp.connect(clickG);
        clickG.connect(panner);
        clickSrc.onended = () => {
          clickSrc.disconnect();
          clickBp.disconnect();
          clickG.disconnect();
        };
        clickSrc.start(time, Math.random() * 6, 0.018);
      }
      return;
    }

    // Variant A (Tide Pool): crisp resonant water-on-water plink (1.3-4.6kHz, Q=7-16, 18-50ms)
    const src = ctx.createBufferSource();
    src.buffer = this.whiteBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1350 + Math.random() * 3300;
    bp.Q.value = 7 + Math.random() * 9;

    const g = ctx.createGain();
    const dur = 0.018 + Math.random() * 0.032;
    const peak = (0.048 + Math.random() * 0.075) * (1.05 - intensity * 0.22);
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    src.connect(bp);
    bp.connect(g);
    g.connect(panner);
    panner.connect(this.puddlesNodes.outGain);
    src.onended = () => {
      src.disconnect();
      bp.disconnect();
      g.disconnect();
      panner.disconnect();
    };
    src.start(time, Math.random() * 6, dur + 0.01);
  }

  private spawnPebbleCluster(
    time: number,
    intensity: number,
    drive: number,
    variant: LayerVariant,
  ): void {
    if (!this.ctx || !this.gravelNodes || !this.whiteBuffer) return;
    const ctx = this.ctx;
    const count =
      variant === 'c'
        ? 2 + Math.floor(Math.random() * (2 + intensity * 3))
        : 2 + Math.floor(Math.random() * (3 + intensity * 4));

    for (let i = 0; i < count; i++) {
      const onset = time + Math.random() * 0.16;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      if (variant === 'c') {
        // Cove Cobbles: heavy deep rounded knocks
        filter.frequency.value = (420 + Math.random() * 780) * (1.12 - intensity * 0.28);
        filter.Q.value = 4.6 + Math.random() * 3.2;
      } else if (variant === 'b') {
        // Pebble Beach: smooth medium stone-on-stone clacks
        filter.frequency.value = (680 + Math.random() * 1250) * (1.15 - intensity * 0.32);
        filter.Q.value = 5.0 + Math.random() * 3.8;
      } else {
        // Shingle Wash: finer coastal beach gravel clicks (capped below high foam hiss band)
        filter.frequency.value = (920 + Math.random() * 1700) * (1.15 - intensity * 0.35);
        filter.Q.value = 3.6 + Math.random() * 3.4;
      }

      const gain = ctx.createGain();
      const dur =
        (variant === 'c' ? 0.028 : variant === 'b' ? 0.022 : 0.016) + Math.random() * 0.032;
      const peak = (0.045 + Math.random() * 0.095) * drive * (0.58 + intensity * 0.72);
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.linearRampToValueAtTime(peak, onset + 0.0035);
      gain.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() - 0.5) * 1.1;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(pan);
      pan.connect(this.gravelNodes.outGain);
      src.onended = () => {
        src.disconnect();
        filter.disconnect();
        gain.disconnect();
        pan.disconnect();
      };

      src.start(onset, Math.random() * (this.whiteBuffer.duration - 0.1), dur + 0.01);
    }
  }

  /**
   * 4-Stage Physically Grounded Coastal Thunder Synthesizer
   * (Fineberg, Walters & Reiss AES 2022 + A. A. Few 1969 weak-shock N-wave broadening
   * + 3D tortuous channel polyline + coastal marine temperature-inversion ducting):
   * - Stage 1: Pre-strike electrical leader crackle (<800 m) + multi-stroke downward-stepping claps
   * - Stage 2: 3D tortuous 14-18 segment lightning channel arrival bank (slant range, azimuth, sin^2 directivity)
   * - Stage 3: Undulating Rumbler (noise amplitude-modulated by 2.5-4.8 Hz low-passed noise) + inversion tail
   * - Stage 4: Sub-Bass Deepener with mandatory hard 30 Hz HPF + Few distance-shifted N-wave peak
   */
  private spawnThunderEvent(time: number): void {
    if (
      !this.ctx ||
      !this.thunderOutGain ||
      !this.brownBufferA ||
      !this.pinkBufferA ||
      !this.whiteBuffer
    ) {
      return;
    }
    const ctx = this.ctx;
    const intensity = this.mix.thunder.intensity / 100;
    const variant: LayerVariant = this.mix.thunder.variant || 'a';

    // Distance regime (km) governing Few N-wave stretching, ISO 9613-1 air absorption & crack brightness
    const distKm =
      variant === 'b'
        ? Math.max(0.22, 1.35 - intensity * 0.98 + (Math.random() - 0.5) * 0.25)
        : variant === 'c'
          ? 5.2 + (1 - intensity) * 6.2 + Math.random() * 2.5
          : Math.max(0.45, 3.6 - intensity * 2.75 + (Math.random() - 0.5) * 0.7);

    const flashStrength = Math.min(
      1,
      (variant === 'c' ? 0.22 : variant === 'b' ? 0.52 : 0.36) +
        intensity * 0.52 * Math.max(0.35, 1.1 - distKm * 0.07),
    );
    this.telemetry.lightningFlash = flashStrength;
    this.telemetry.lastThunderAt = performance.now();

    // Compact perceptual onset delay after visual flash (capped so audition/listening feels responsive)
    const arrivalDelay = variant === 'b' ? 0.08 : Math.min(1.45, 0.14 + distKm * 0.14);
    const start = time + arrivalDelay;
    const basePan = (Math.random() - 0.5) * (distKm > 4 ? 0.75 : 1.15);

    // Scene choreography: duck surf sub-bass by ~4 dB and trigger 12-16 s gull-silence window
    if (distKm < 4.5 || intensity > 0.45) {
      this.thunderDuckUntil = Math.max(this.thunderDuckUntil, start + 2.4 + intensity * 1.4);
      this.gullSilentUntil = Math.max(this.gullSilentUntil, start + 12 + Math.random() * 5);
    }

    // ISO 9613-1 distance air-absorption ceiling for cracks/tears
    const isoCrackLp = Math.max(220, Math.min(6200, 5600 * Math.exp(-distKm * 0.52)));

    // --- STAGE 1: Pre-Strike Electrical Leader Crackle (< 0.85 km) & Multi-Stroke Claps ---
    if (distKm < 0.85 && variant !== 'c') {
      const prePanner = ctx.createStereoPanner();
      prePanner.pan.value = basePan;
      prePanner.connect(this.thunderOutGain);

      const crackles = 3 + Math.floor(Math.random() * 4);
      const leaderSpan = 0.035 + Math.random() * 0.075;
      for (let c = 0; c < crackles; c++) {
        const onset = Math.max(time + 0.01, start - leaderSpan + (c / crackles) * leaderSpan * 0.9);
        const src = ctx.createBufferSource();
        src.buffer = this.whiteBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2600 + Math.random() * 3800;
        bp.Q.value = 2.6 + Math.random() * 2.4;
        const g = ctx.createGain();
        const peak = (0.08 + Math.random() * 0.14) * (1 - distKm) * (0.65 + intensity * 0.5);
        g.gain.setValueAtTime(0.0001, onset);
        g.gain.linearRampToValueAtTime(peak, onset + 0.0018);
        g.gain.exponentialRampToValueAtTime(0.0001, onset + 0.014 + Math.random() * 0.014);

        src.connect(bp);
        bp.connect(g);
        g.connect(prePanner);
        const isLast = c === crackles - 1;
        src.onended = () => {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
          if (isLast) prePanner.disconnect();
        };
        src.start(onset, Math.random() * 5, 0.036);
      }
    }

    // Multi-stroke claps (~62% emit 1-2 primary claps) stepping downward in frequency
    if (distKm < 4.8 && variant !== 'c') {
      const strokes = Math.random() < 0.62 ? (Math.random() < 0.55 ? 2 : 1) : 3;
      for (let s = 0; s < strokes; s++) {
        const onset = start + s * (0.14 + Math.random() * 0.24);
        const isEven = s % 2 === 0;
        const src = ctx.createBufferSource();
        src.buffer = isEven ? this.pinkBufferA : this.whiteBuffer;

        const hp = ctx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 85;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        const fcStart = Math.min(isoCrackLp, (variant === 'b' ? 920 : 540) * Math.pow(0.76, s) + intensity * 420);
        bp.frequency.setValueAtTime(fcStart, onset);
        bp.frequency.exponentialRampToValueAtTime(Math.max(95, fcStart * 0.28), onset + 0.65);
        bp.Q.value = 0.75;

        const g = ctx.createGain();
        const clapPeak =
          (variant === 'b' ? 0.44 : 0.26) *
          Math.pow(0.74, s) *
          (0.55 + intensity * 0.65) *
          Math.max(0.25, 1.15 - distKm * 0.2);
        const dur = 0.35 + Math.random() * 0.45;
        g.gain.setValueAtTime(0.0001, onset);
        g.gain.linearRampToValueAtTime(clapPeak, onset + (distKm < 0.9 ? 0.006 : 0.024));
        g.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

        const pan = ctx.createStereoPanner();
        pan.pan.value = Math.max(-0.85, Math.min(0.85, basePan + (Math.random() - 0.5) * 0.16));

        src.connect(hp);
        hp.connect(bp);
        bp.connect(g);
        g.connect(pan);
        pan.connect(this.thunderOutGain);
        src.onended = () => {
          src.disconnect();
          hp.disconnect();
          bp.disconnect();
          g.disconnect();
          pan.disconnect();
        };
        src.start(onset, Math.random() * 6, dur + 0.05);
      }
    }

    // --- STAGE 2: 3D Tortuous Lightning Channel Arrival Bank (14-18 macro-segments) ---
    const segCount = variant === 'c' ? 10 : 14 + Math.floor(Math.random() * 4);
    const baseDistM = distKm * 1000;
    const baseAz = basePan * 1.05;
    let xM = baseDistM * Math.sin(baseAz);
    let yM = baseDistM * Math.cos(baseAz);
    let zM = 120;
    const segs: Array<{r: number; az: number; directivity: number}> = [];
    let rMin = Infinity;

    for (let k = 0; k < segCount; k++) {
      const dx = (Math.random() - 0.5) * 340;
      const dy = (Math.random() - 0.5) * 280;
      const dz = 160 + Math.random() * 210;
      const nx = xM + dx;
      const ny = yM + dy;
      const nz = zM + dz;
      const mx = 0.5 * (xM + nx);
      const my = 0.5 * (yM + ny);
      const mz = 0.5 * (zM + nz);
      const r = Math.sqrt(mx * mx + my * my + mz * mz);
      if (r < rMin) rMin = r;

      // Broadside cylindrical segment radiation: sin^2(psi_k)
      const segLen = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const cosPsi = Math.abs((dx * mx + dy * my + dz * mz) / (segLen * Math.max(1, r)));
      const sin2Psi = Math.max(0.14, 1.0 - cosPsi * cosPsi);
      const az = Math.atan2(mx, Math.max(120, Math.abs(my)));

      segs.push({r, az, directivity: sin2Psi});
      xM = nx;
      yM = ny;
      zM = nz;
    }

    let maxArrivalOffset = 0;
    for (let k = 0; k < segs.length; k++) {
      const seg = segs[k];
      // Compress extreme vertical spread gently so distant rumbles stay cohesive
      const rawOffset = (seg.r - rMin) / 343.0;
      const tOffset = Math.min(7.5, rawOffset * 0.72);
      if (tOffset > maxArrivalOffset) maxArrivalOffset = tOffset;
      const segOnset = start + tOffset;

      // Only spawn audible segment tears for broadside or nearby segments (keeps node budget crisp)
      if (seg.directivity < 0.25 && k % 2 === 1) continue;

      const src = ctx.createBufferSource();
      src.buffer = this.pinkBufferA;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 65;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const segKm = seg.r / 1000;
      const segCut = Math.max(135, Math.min(1450, 1650 * Math.exp(-segKm * 0.34) * (0.75 + Math.random() * 0.45)));
      lp.frequency.setValueAtTime(segCut, segOnset);
      lp.frequency.exponentialRampToValueAtTime(Math.max(85, segCut * 0.48), segOnset + 0.55);
      lp.Q.value = 0.65;

      const g = ctx.createGain();
      const segDur = 0.28 + Math.random() * 0.46 + segKm * 0.06;
      const segPeak =
        (variant === 'c' ? 0.14 : 0.24 + intensity * 0.22) *
        seg.directivity *
        Math.min(1.0, (rMin / Math.max(250, seg.r)) * 1.1) *
        (0.65 + Math.random() * 0.55);
      g.gain.setValueAtTime(0.0001, segOnset);
      g.gain.linearRampToValueAtTime(segPeak, segOnset + 0.03 + segKm * 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, segOnset + segDur);

      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.88, Math.min(0.88, seg.az * 0.85));

      src.connect(hp);
      hp.connect(lp);
      lp.connect(g);
      g.connect(pan);
      pan.connect(this.thunderOutGain);
      src.onended = () => {
        src.disconnect();
        hp.disconnect();
        lp.disconnect();
        g.disconnect();
        pan.disconnect();
      };
      src.start(segOnset, Math.random() * 7, segDur + 0.08);
    }

    // --- STAGE 3: Undulating Rolling Tail (Rumbler) + Marine Inversion Ducting ---
    const inversionFactor = variant === 'c' ? 0.92 : variant === 'a' ? 0.48 : 0.22;
    const rumblerDur = Math.min(
      21,
      Math.max(7.2, maxArrivalOffset + 6.8 + inversionFactor * 7.2 + Math.random() * 2.5),
    );
    const rumblerSrc = ctx.createBufferSource();
    rumblerSrc.buffer = this.brownBufferA;
    rumblerSrc.loop = true;

    const rumblerHp = ctx.createBiquadFilter();
    rumblerHp.type = 'highpass';
    rumblerHp.frequency.value = 34; // Keeps Rumbler clean above Deepener floor

    const rumblerLp = ctx.createBiquadFilter();
    rumblerLp.type = 'lowpass';
    const rumblerCut =
      variant === 'c' ? 115 + intensity * 45 : Math.max(105, 250 - distKm * 22 + intensity * 65);
    rumblerLp.frequency.setValueAtTime(rumblerCut, start);
    rumblerLp.frequency.exponentialRampToValueAtTime(Math.max(68, rumblerCut * 0.52), start + rumblerDur);
    rumblerLp.Q.value = 0.65;

    // Fineberg et al. undulating modulation: WN2 filtered at 2.5-4.5 Hz modulating Rumbler gain
    const modSrc = ctx.createBufferSource();
    modSrc.buffer = this.pinkBufferA;
    modSrc.loop = true;
    const modLp = ctx.createBiquadFilter();
    modLp.type = 'lowpass';
    modLp.frequency.value = 2.6 + Math.random() * 2.0;
    const modDepth = ctx.createGain();
    modDepth.gain.value = 0.42;

    const rumblerModGain = ctx.createGain();
    rumblerModGain.gain.value = 0.65;

    const rumblerEnv = ctx.createGain();
    const rumblerPeak = (variant === 'c' ? 0.48 : 0.42 + intensity * 0.36) * (0.9 + inversionFactor * 0.25);
    rumblerEnv.gain.setValueAtTime(0.0001, start);
    rumblerEnv.gain.linearRampToValueAtTime(rumblerPeak, start + 0.42 + distKm * 0.08);
    rumblerEnv.gain.setTargetAtTime(rumblerPeak * 0.52, start + 1.8, rumblerDur * 0.22);
    rumblerEnv.gain.exponentialRampToValueAtTime(0.0001, start + rumblerDur);

    const rumblerPan = ctx.createStereoPanner();
    rumblerPan.pan.value = basePan * (variant === 'c' ? 0.3 : 0.55);

    modSrc.connect(modLp);
    modLp.connect(modDepth);
    modDepth.connect(rumblerModGain.gain);

    rumblerSrc.connect(rumblerHp);
    rumblerHp.connect(rumblerLp);
    rumblerLp.connect(rumblerModGain);
    rumblerModGain.connect(rumblerEnv);
    rumblerEnv.connect(rumblerPan);
    rumblerPan.connect(this.thunderOutGain);

    rumblerSrc.onended = () => {
      rumblerSrc.disconnect();
      modSrc.disconnect();
      modLp.disconnect();
      modDepth.disconnect();
      rumblerHp.disconnect();
      rumblerLp.disconnect();
      rumblerModGain.disconnect();
      rumblerEnv.disconnect();
      rumblerPan.disconnect();
    };
    modSrc.start(start, Math.random() * 5);
    modSrc.stop(start + rumblerDur + 0.12);
    rumblerSrc.start(start, Math.random() * 8);
    rumblerSrc.stop(start + rumblerDur + 0.12);

    // --- STAGE 4: Sub-Bass Foundation (Deepener) — Hard 30 Hz HPF + Few Weak-Shock Broadening ---
    // Few (1969): tau(r) ~ r^(1/4), shifting 50 kJ/m peak from ~81 Hz @ 0.2 km down to ~32 Hz @ 8 km
    const fewPeakHz = Math.max(33, Math.min(82, 81 * Math.pow(0.2 / Math.max(0.18, distKm), 0.25)));
    const deepDur = Math.min(13, 4.6 + distKm * 0.75 + inversionFactor * 3.2);

    const deepSrc = ctx.createBufferSource();
    deepSrc.buffer = this.brownBufferA;
    deepSrc.loop = true;

    // Mandatory 30 Hz HPF (Fineberg et al. post-listening-test fix eliminating infrasonic distortion)
    const deepHp = ctx.createBiquadFilter();
    deepHp.type = 'highpass';
    deepHp.frequency.value = 30;
    deepHp.Q.value = 0.707;

    const deepPeak = ctx.createBiquadFilter();
    deepPeak.type = 'peaking';
    deepPeak.frequency.value = fewPeakHz;
    deepPeak.Q.value = 1.45;
    deepPeak.gain.value = 5.5;

    const deepLp = ctx.createBiquadFilter();
    deepLp.type = 'lowpass';
    deepLp.frequency.value = variant === 'c' ? 92 : 125;
    deepLp.Q.value = 0.7;

    const deepEnv = ctx.createGain();
    const deepAmp = (variant === 'c' ? 0.54 : 0.5 + intensity * 0.45);
    deepEnv.gain.setValueAtTime(0.0001, start);
    deepEnv.gain.linearRampToValueAtTime(deepAmp, start + 0.24 + distKm * 0.05);
    deepEnv.gain.exponentialRampToValueAtTime(0.0001, start + deepDur);

    deepSrc.connect(deepHp);
    deepHp.connect(deepPeak);
    deepPeak.connect(deepLp);
    deepLp.connect(deepEnv);
    deepEnv.connect(this.thunderOutGain);
    deepSrc.onended = () => {
      deepSrc.disconnect();
      deepHp.disconnect();
      deepPeak.disconnect();
      deepLp.disconnect();
      deepEnv.disconnect();
    };
    deepSrc.start(start, Math.random() * 9);
    deepSrc.stop(start + deepDur + 0.12);
  }

  /**
   * Physically Grounded Coastal Seagull & Shorebird Engine:
   * Primary path dispatches parameters to the off-thread Dual-Voice Takens-Bogdanov Mindlin RK4
   * avian syrinx + Hardouin (2014) open-open uniform tracheal waveguide + OEC Helmholtz resonance +
   * conical beak-gape HPF + flying Doppler flyby (11.3-14.5 m/s) + Weibull-Hawkes answering flock.
   * Bright open-sky timbre is preserved across all three variants.
   */
  private spawnCoastalBirdEvent(time: number, isManualAudition = false): void {
    if (!this.ctx || !this.birdsOutGain || !this.pinkBufferA || !this.brassCurve) return;
    const ctx = this.ctx;
    const intensity = this.mix.birds.intensity / 100;
    const variant: LayerVariant = this.mix.birds.variant || 'a';

    // Bright shoreline sandpiper peeps (42% of Variant C calls)
    if (variant === 'c' && !isManualAudition && Math.random() < 0.42) {
      const pan = (Math.random() - 0.5) * 1.5;
      const distAtten = 0.4 + Math.random() * 0.28;
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      panner.connect(this.birdsOutGain);
      const peeps = 3 + Math.floor(Math.random() * 3);
      const base = 3350 + Math.random() * 750;
      for (let i = 0; i < peeps; i++) {
        const onset = time + i * (0.165 + Math.random() * 0.055);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 6400;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(base * 0.94, onset);
        osc.frequency.exponentialRampToValueAtTime(base * 1.18, onset + 0.042);
        osc.frequency.exponentialRampToValueAtTime(base * 0.9, onset + 0.11);

        g.gain.setValueAtTime(0.0001, onset);
        g.gain.linearRampToValueAtTime(0.088 * distAtten * (1 - i * 0.09), onset + 0.014);
        g.gain.exponentialRampToValueAtTime(0.0001, onset + 0.12);

        osc.connect(lp);
        lp.connect(g);
        g.connect(panner);
        const isLast = i === peeps - 1;
        osc.onended = () => {
          osc.disconnect();
          lp.disconnect();
          g.disconnect();
          if (isLast) panner.disconnect();
        };
        osc.start(onset);
        osc.stop(onset + 0.14);
      }
      return;
    }

    // Primary Path: Off-thread Dual-Voice Mindlin RK4 Avian Syrinx AudioWorklet
    if (this.actorsWorklet) {
      const flyDir = Math.random() < 0.5 ? 1 : -1;
      const speed = (11.3 + Math.random() * 3.2) * flyDir; // GPS Herring Gull speed 11.3-14.5 m/s
      const panCenter = (Math.random() - 0.5) * 1.15;

      const scheduleMindlinGull = (
        at: number,
        callType: 'kyow' | 'long' | 'mew' | 'kek',
        isDistant: boolean,
        bearing: number,
      ) => {
        const yDist = isDistant ? 52 + Math.random() * 32 : 20 + Math.random() * 18;
        const zAlt = isDistant ? 18 + Math.random() * 14 : 12 + Math.random() * 10;
        const isoLp = isDistant ? 4200 + Math.random() * 900 : 6600 + Math.random() * 1400;
        const distGain = isDistant ? 0.19 + Math.random() * 0.07 : 0.34 + Math.random() * 0.08;
        const panSpan = isDistant ? 0.16 : 0.34;
        const panS = Math.max(-0.88, Math.min(0.88, bearing - flyDir * panSpan * 0.5));
        const panE = Math.max(-0.88, Math.min(0.88, bearing + flyDir * panSpan * 0.5));

        if (callType === 'long') {
          // Authentic 3-Phase Herring Gull Long Call ("Trumpeting"):
          // Phase I low raspy SNILC drop -> Phase II rising -> Phase III bright arched open-beak series
          let cursor = at;
          this.queueActorMessage(cursor, {
            type: 'birdCall',
            dur: 0.42,
            gamma: 6400 + Math.random() * 500,
            asym: 1.24,
            alpha: -0.15,
            betaStart: -0.14,
            betaPeak: -0.025,
            betaEnd: -0.014,
            peakRatio: 0.3,
            eps: 0.018,
            eta: 0.3,
            gain: distGain * 0.85,
            breathAmt: 0.14,
            vtl: 0.215,
            trachRefl: 0.66,
            oecFreq: 2150,
            oecQ: 2.3,
            beakHp: 840,
            isoLp,
            vx: speed * 0.5,
            y0: yDist,
            z0: zAlt,
            panStart: panS,
            panEnd: panS + (panE - panS) * 0.2,
          });
          cursor += 0.48;

          const arches = 3 + Math.floor(Math.random() * 3);
          for (let a = 0; a < arches; a++) {
            const uDur = 0.23 + Math.random() * 0.08;
            const frac = (a + 1) / (arches + 1);
            this.queueActorMessage(cursor, {
              type: 'birdCall',
              dur: uDur,
              gamma: 8600 + Math.random() * 700 - a * 180,
              asym: 1.18 + Math.random() * 0.12,
              alpha: -0.15,
              betaStart: -0.22,
              betaPeak: -0.31,
              betaEnd: -0.09,
              peakRatio: 0.24,
              eps: 0.016,
              eta: 0.22,
              gain: distGain * (1.05 - a * 0.08),
              breathAmt: 0.16,
              vtl: 0.222, // +10% tracheal elongation during head-toss display
              trachRefl: 0.64,
              oecFreq: 2650 + Math.random() * 350,
              oecQ: 2.5,
              beakHp: 1120, // Open-beak bright radiation
              isoLp,
              vx: speed * 0.65,
              y0: yDist,
              z0: zAlt,
              panStart: panS + (panE - panS) * frac,
              panEnd: panS + (panE - panS) * Math.min(1, frac + 0.18),
            });
            cursor += uDur + 0.11 + Math.random() * 0.05;
          }
          return cursor;
        }

        if (callType === 'kek') {
          // Staccato vigilance kek burst illuminating open-open tracheal formants F1-F4
          let cursor = at;
          const units = 4 + Math.floor(Math.random() * 3);
          for (let u = 0; u < units; u++) {
            const uDur = 0.095 + Math.random() * 0.035;
            this.queueActorMessage(cursor, {
              type: 'birdCall',
              dur: uDur,
              gamma: 6000 + Math.random() * 650,
              asym: 1.28,
              alpha: -0.15,
              betaStart: -0.085,
              betaPeak: -0.032,
              betaEnd: -0.015,
              peakRatio: 0.2,
              eps: 0.022,
              eta: 0.34,
              gain: distGain * (1.0 - u * 0.07),
              breathAmt: 0.15,
              vtl: 0.205,
              trachRefl: 0.72,
              oecFreq: 2450 + Math.random() * 300,
              oecQ: 2.8,
              beakHp: 960,
              isoLp,
              vx: speed * 0.85,
              y0: yDist,
              z0: zAlt,
              panStart: panS,
              panEnd: panE,
            });
            cursor += uDur + 0.085 + Math.random() * 0.035;
          }
          return cursor;
        }

        if (callType === 'mew') {
          // Soft plaintive downward mew call near SNILC boundary
          const dur = 0.68 + Math.random() * 0.28;
          this.queueActorMessage(at, {
            type: 'birdCall',
            dur,
            gamma: 6900 + Math.random() * 550,
            asym: 1.21,
            alpha: -0.15,
            betaStart: -0.12,
            betaPeak: -0.065,
            betaEnd: -0.016,
            peakRatio: 0.28,
            eps: 0.012,
            eta: 0.24,
            gain: distGain * 0.9,
            breathAmt: 0.12,
            vtl: 0.212,
            trachRefl: 0.68,
            oecFreq: 2150,
            oecQ: 2.4,
            beakHp: 880,
            isoLp,
            vx: speed * 0.7,
            y0: yDist,
            z0: zAlt,
            panStart: panS,
            panEnd: panE,
          });
          return at + dur;
        }

        // Bright open-sky kyow / flying Doppler cry (Hopf regime -> plunging sweep)
        let cursor = at;
        const cries = variant === 'b' ? 3 : isDistant ? 1 : Math.random() < 0.45 ? 1 : 2;
        for (let c = 0; c < cries; c++) {
          const dur = (variant === 'b' ? 0.26 : 0.36) + Math.random() * 0.14;
          this.queueActorMessage(cursor, {
            type: 'birdCall',
            dur,
            gamma: (variant === 'b' ? 9300 : 8900) + Math.random() * 800 - c * 220,
            asym: 1.2 + Math.random() * 0.14,
            alpha: -0.15,
            betaStart: -0.25,
            betaPeak: -0.314,
            betaEnd: -0.075,
            peakRatio: 0.22,
            eps: variant === 'b' ? 0.023 : 0.015,
            eta: 0.26,
            gain: distGain * (1.0 - c * 0.12),
            breathAmt: 0.16,
            vtl: 0.198,
            trachRefl: 0.62,
            oecFreq: 2700 + Math.random() * 420,
            oecQ: 2.4,
            beakHp: 1100,
            isoLp,
            vx: speed,
            y0: yDist,
            z0: zAlt,
            panStart: panS,
            panEnd: panE,
          });
          cursor += dur + (variant === 'b' ? 0.13 : 0.26) + Math.random() * 0.1;
        }
        return cursor;
      };

      // Dispatch lead gull call based on variant
      let leadEnd = time + 0.5;
      if (variant === 'b') {
        const pick = Math.random() < 0.52 ? 'kyow' : 'kek';
        leadEnd = scheduleMindlinGull(time, pick, false, panCenter);
      } else if (variant === 'c') {
        const pick = Math.random() < 0.55 ? 'kyow' : 'mew';
        leadEnd = scheduleMindlinGull(time, pick, true, panCenter);
      } else {
        const r = Math.random();
        const pick = r < 0.5 ? 'kyow' : r < 0.8 ? 'long' : 'mew';
        leadEnd = scheduleMindlinGull(time, pick, false, panCenter);
      }

      // Weibull-Hawkes Call-and-Response Flocking: 1-2 distant conspecific gulls answer 0.55-2.1s later
      const answerChance = isManualAudition ? 0.8 : variant === 'c' ? 0.45 : 0.68 + intensity * 0.2;
      if (Math.random() < answerChance) {
        const answers = variant === 'b' && Math.random() < 0.45 ? 2 : 1;
        for (let a = 0; a < answers; a++) {
          const answerAt = leadEnd + 0.45 + a * 0.7 + Math.random() * 1.15;
          const oppositeBearing = Math.max(
            -0.88,
            Math.min(0.88, -panCenter * (0.55 + Math.random() * 0.45) + (Math.random() - 0.5) * 0.35),
          );
          const answerType = variant === 'b' ? 'kyow' : Math.random() < 0.65 ? 'kyow' : 'mew';
          scheduleMindlinGull(answerAt, answerType, true, oppositeBearing);
        }
      }
      return;
    }

    // Fallback formant/waveshaping gull path when AudioWorklet is unavailable (with full onended cleanup)
    const pan = (Math.random() - 0.5) * (variant === 'c' ? 1.55 : 1.35);
    const distanceAtten =
      variant === 'c' ? 0.36 + Math.random() * 0.3 : 0.5 + Math.random() * 0.45;
    const base = 960 + Math.random() * 240;
    const dur = 0.44 + Math.random() * 0.2;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.birdsOutGain);

    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(base * 0.84, time);
    osc.frequency.exponentialRampToValueAtTime(base * 1.22, time + dur * 0.24);
    osc.frequency.exponentialRampToValueAtTime(base * 0.66, time + dur);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.brassCurve;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2350;
    bp.Q.value = 2.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.22 * distanceAtten, time + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);

    osc.connect(shaper);
    shaper.connect(bp);
    bp.connect(g);
    g.connect(panner);
    osc.onended = () => {
      osc.disconnect();
      shaper.disconnect();
      bp.disconnect();
      g.disconnect();
      panner.disconnect();
    };
    osc.start(time);
    osc.stop(time + dur + 0.04);
  }

  /**
   * Unified Pneumatic Marine Foghorn Synthesizer (Type F2T Diaphone, COLREG Supertyfon, Steam Chime):
   * - Pneumatic pressure envelope P(t) (55-85 ms attack w/ 4% overshoot, compressor drift, authentic release)
   * - Type F2T two-tone stepped pitch + piston coast-down terminal grunt down to ~90 Hz
   * - COLREG Vessel >=200 m dual-whistle offset >=12 Hz beating Supertyfon
   * - 3-note Steam Chime chord with upward 1.5-2.5 semitone valve-opening pitch scoop + pink steam hiss
   * - Hirschberg/Gilbert asymmetric nonlinear bore steepening (hornCurve)
   * - 2nd-order Butterworth horn-flare cutoff HPF (fc ~ 0.75 * f_low) + 3 horn standing-mode formants
   * - Attack/release 400-1800 Hz pneumatic valve-chuff bursts
   * - ISO 9613-1 multi-km fog LPF + +3 dB sea-surface reinforcement (<250 Hz) + damped headland slap echoes
   */
  private spawnFoghornEvent(
    time: number,
    intensity: number,
    variant: LayerVariant,
    durOverride?: number,
  ): void {
    if (
      !this.ctx ||
      !this.foghornOutGain ||
      !this.pinkBufferA ||
      !this.brassCurve ||
      !this.hornCurve
    ) {
      return;
    }
    const ctx = this.ctx;

    const isSteamChime = variant === 'c' && Math.random() < 0.52;
    const dur =
      durOverride ??
      (variant === 'b' ? 4.2 + Math.random() * 1.1 : variant === 'c' ? 3.2 + Math.random() * 0.8 : 2.8 + Math.random() * 0.7);

    // Scene choreography: gently duck ambient wind (-2.6 dB) and defer close gulls during foghorn blasts
    this.foghornActiveUntil = Math.max(this.foghornActiveUntil, time + dur + 1.3);

    // Release time: 450-560 ms diaphone piston coast-down vs 105 ms Tyfon diaphragm shutoff vs 280 ms steam sag
    const releaseDur = variant === 'a' ? 0.52 : variant === 'b' ? 0.13 : isSteamChime ? 0.28 : 0.42;
    const attackDur = variant === 'b' ? 0.055 : variant === 'a' ? 0.075 : 0.11;

    // Statutory & historical fundamental tuning
    const fLow =
      variant === 'b'
        ? 98 + Math.random() * 18 // COLREG Vessel >=200 m Supertyfon (70-200 Hz)
        : variant === 'c'
          ? isSteamChime
            ? 172 + Math.random() * 26 // 3-bell maritime steam chime root
            : 122 + Math.random() * 16 // Distant 5 km offshore diaphone
          : 118 + Math.random() * 14; // Type F2T sustained low tone (90-140 Hz)
    const fHigh = variant === 'a' ? fLow * 1.72 : fLow; // Type F2T high step (~205-230 Hz)

    // Pressure-driven oscillator sum -> Hirschberg/Gilbert bore steepening -> horn cutoff HPF -> 3 formants
    const boreDrive = ctx.createGain();
    boreDrive.gain.setValueAtTime(0.18, time);
    boreDrive.gain.linearRampToValueAtTime(1.04, time + attackDur); // 4% valve overshoot
    boreDrive.gain.linearRampToValueAtTime(0.96, time + attackDur + 0.12);
    boreDrive.gain.setValueAtTime(0.94, time + dur);
    boreDrive.gain.exponentialRampToValueAtTime(0.18, time + dur + releaseDur);

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.hornCurve;
    shaper.oversample = '2x';

    // 2nd-order Butterworth exponential horn-flare cutoff HPF (f_c ~ 0.75 * f_low)
    const hornCutoffHp = ctx.createBiquadFilter();
    hornCutoffHp.type = 'highpass';
    hornCutoffHp.frequency.value = Math.max(58, fLow * 0.75);
    hornCutoffHp.Q.value = 0.707;

    // 3 peaking horn standing-mode formants (1.8x, 3.1x, 4.9x fundamental)
    const f1 = ctx.createBiquadFilter();
    f1.type = 'peaking';
    f1.frequency.value = fLow * 1.82;
    f1.Q.value = 3.4;
    f1.gain.value = 5.5;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'peaking';
    f2.frequency.value = fLow * 3.1;
    f2.Q.value = 4.2;
    f2.gain.value = 4.2;

    const f3 = ctx.createBiquadFilter();
    f3.type = 'peaking';
    f3.frequency.value = Math.min(2800, fLow * 4.9);
    f3.Q.value = 4.8;
    f3.gain.value = isSteamChime ? 2.8 : 3.2;

    // Over-water propagation: ISO 9613-1 multi-km fog LPF + +3 dB sea-surface reinforcement (<250 Hz)
    const distKm = variant === 'c' ? (isSteamChime ? 2.4 : 4.8) : variant === 'b' ? 2.6 : 1.9;
    const isoCut = Math.max(260, Math.min(920, 1080 * Math.exp(-distKm * 0.28) + intensity * 120));

    const fogLp1 = ctx.createBiquadFilter();
    fogLp1.type = 'lowpass';
    fogLp1.frequency.value = isoCut;
    fogLp1.Q.value = 0.65;

    const fogLp2 = ctx.createBiquadFilter();
    fogLp2.type = 'lowpass';
    fogLp2.frequency.value = isoCut * 1.28;
    fogLp2.Q.value = 0.55;

    const seaBoost = ctx.createBiquadFilter();
    seaBoost.type = 'lowshelf';
    seaBoost.frequency.value = 250;
    seaBoost.gain.value = 3.0; // ISO 9613-2 coherent reflection over sea surface below 250 Hz

    // Pneumatic envelope + subtle 1.6 Hz compressor drift
    const driftLfo = ctx.createOscillator();
    driftLfo.type = 'sine';
    driftLfo.frequency.value = 1.4 + Math.random() * 1.1;
    const driftDepth = ctx.createGain();
    driftDepth.gain.value = 0.016;

    const envGain = ctx.createGain();
    const peak = (variant === 'c' ? 0.25 : 0.34) + intensity * 0.11;
    envGain.gain.setValueAtTime(0.0001, time);
    envGain.gain.linearRampToValueAtTime(peak * 1.04, time + attackDur);
    envGain.gain.linearRampToValueAtTime(peak * 0.96, time + attackDur + 0.14);
    envGain.gain.setValueAtTime(peak * 0.94, time + dur);
    envGain.gain.exponentialRampToValueAtTime(0.0001, time + dur + releaseDur);

    driftLfo.connect(driftDepth);
    driftDepth.connect(envGain.gain);

    const hornPanVal = -0.45 + Math.random() * 0.9;
    const panner = ctx.createStereoPanner();
    panner.pan.value = hornPanVal;

    // 1-2 damped coastal headland slap echoes (1.1-2.4 s delay, -16 to -21 dB)
    const slapDelay = ctx.createDelay(3.0);
    const slapTime = 1.15 + Math.random() * 1.15;
    slapDelay.delayTime.value = slapTime;
    const slapLp = ctx.createBiquadFilter();
    slapLp.type = 'lowpass';
    slapLp.frequency.value = 340;
    const slapGain = ctx.createGain();
    slapGain.gain.value = 0.14; // ~ -17 dB
    const slapPan = ctx.createStereoPanner();
    slapPan.pan.value = -hornPanVal * 0.7;

    boreDrive.connect(shaper);
    shaper.connect(hornCutoffHp);
    hornCutoffHp.connect(f1);
    f1.connect(f2);
    f2.connect(f3);
    f3.connect(fogLp1);
    fogLp1.connect(fogLp2);
    fogLp2.connect(seaBoost);
    seaBoost.connect(envGain);
    envGain.connect(panner);
    panner.connect(this.foghornOutGain);

    envGain.connect(slapDelay);
    slapDelay.connect(slapLp);
    slapLp.connect(slapGain);
    slapGain.connect(slapPan);
    slapPan.connect(this.foghornOutGain);

    const totalStop = time + dur + releaseDur + 0.08;
    const cleanupAt = totalStop + slapTime + 0.15;

    // Helper to spawn one band-limited dual-wave pneumatic horn voice (sawtooth + slotted pulse)
    const addPneumaticVoice = (
      startHz: number,
      sustainHz: number,
      endGruntHz: number,
      stepMidTime: number | null,
      voiceGain: number,
      scoopUp: boolean,
    ) => {
      const types: OscillatorType[] = ['sawtooth', 'square'];
      const weights = [0.68, 0.32];
      for (let i = 0; i < types.length; i++) {
        const osc = ctx.createOscillator();
        osc.type = types[i];
        const og = ctx.createGain();
        og.gain.value = voiceGain * weights[i];

        if (scoopUp) {
          // Steam whistle upward 2-semitone pressure scoop on valve opening + closure sag
          osc.frequency.setValueAtTime(startHz * 0.885, time);
          osc.frequency.exponentialRampToValueAtTime(sustainHz, time + 0.24);
        } else {
          osc.frequency.setValueAtTime(startHz * 0.97, time);
          osc.frequency.exponentialRampToValueAtTime(startHz, time + attackDur);
        }

        if (stepMidTime !== null && dur > 1.3) {
          // Type F2T cammed two-tone step from high pitch to sustained low pitch over 125 ms
          osc.frequency.setValueAtTime(startHz, time + stepMidTime);
          osc.frequency.exponentialRampToValueAtTime(sustainHz, time + stepMidTime + 0.125);
        }

        // Valve closure pitch behavior: Type F/F2T terminal grunt vs subtle sag
        osc.frequency.setValueAtTime(sustainHz, time + dur);
        osc.frequency.exponentialRampToValueAtTime(Math.max(55, endGruntHz), time + dur + releaseDur);

        osc.connect(og);
        og.connect(boreDrive);
        osc.onended = () => {
          osc.disconnect();
          og.disconnect();
        };
        osc.start(time);
        osc.stop(totalStop);
      }
    };

    if (variant === 'a') {
      // Lighthouse Type F2T Two-Tone Diaphone: high ~215 Hz -> mid-blast step to ~125 Hz -> ~88 Hz grunt
      const stepOffset = dur * 0.44;
      addPneumaticVoice(fHigh, fLow, 88 + Math.random() * 6, stepOffset, 0.52, false);
    } else if (variant === 'b') {
      // COLREG Vessel >=200 m Supertyfon: dual-whistle offset >= 12 Hz statutory beating
      const beatOffsetHz = 12 + Math.random() * 5;
      addPneumaticVoice(fLow, fLow, fLow * 0.96, null, 0.36, false);
      addPneumaticVoice(fLow + beatOffsetHz, fLow + beatOffsetHz, (fLow + beatOffsetHz) * 0.96, null, 0.32, false);
    } else if (isSteamChime) {
      // Classic 3-Bell Maritime Steam Chime (root + minor third/fourth + fifth, upward pressure scoop)
      addPneumaticVoice(fLow, fLow, fLow * 0.91, null, 0.3, true);
      addPneumaticVoice(fLow * 1.25, fLow * 1.25, fLow * 1.14, null, 0.24, true);
      addPneumaticVoice(fLow * 1.5, fLow * 1.5, fLow * 1.36, null, 0.2, true);
    } else {
      // Distant 5 km offshore Type F diaphone with terminal piston grunt
      addPneumaticVoice(fLow * 1.38, fLow * 1.38, 86, null, 0.48, false);
    }

    // Pneumatic valve-chuff bursts (400-1,800 Hz) on attack & release + steam hiss for chime
    const spawnChuff = (onset: number, chuffDur: number, chuffGain: number, centerHz: number) => {
      const cSrc = ctx.createBufferSource();
      cSrc.buffer = this.pinkBufferA!;
      const cBp = ctx.createBiquadFilter();
      cBp.type = 'bandpass';
      cBp.frequency.value = centerHz;
      cBp.Q.value = 1.4;
      const cG = ctx.createGain();
      cG.gain.setValueAtTime(0.0001, onset);
      cG.gain.linearRampToValueAtTime(chuffGain, onset + 0.018);
      cG.gain.exponentialRampToValueAtTime(0.0001, onset + chuffDur);
      cSrc.connect(cBp);
      cBp.connect(cG);
      cG.connect(fogLp1);
      cSrc.onended = () => {
        cSrc.disconnect();
        cBp.disconnect();
        cG.disconnect();
      };
      cSrc.start(onset, Math.random() * 6, chuffDur + 0.04);
    };

    spawnChuff(time, 0.14, isSteamChime ? 0.24 : 0.16, isSteamChime ? 1450 : 950);
    spawnChuff(time + dur, 0.16, 0.12, 780);
    if (isSteamChime) {
      // Continuous broadband steam hiss throughout whistle sustain
      spawnChuff(time + 0.04, dur + releaseDur * 0.6, 0.19, 1750);
    }

    driftLfo.start(time);
    driftLfo.stop(cleanupAt);
    driftLfo.onended = () => {
      driftLfo.disconnect();
      driftDepth.disconnect();
      boreDrive.disconnect();
      shaper.disconnect();
      hornCutoffHp.disconnect();
      f1.disconnect();
      f2.disconnect();
      f3.disconnect();
      fogLp1.disconnect();
      fogLp2.disconnect();
      seaBoost.disconnect();
      envGain.disconnect();
      panner.disconnect();
      slapDelay.disconnect();
      slapLp.disconnect();
      slapGain.disconnect();
      slapPan.disconnect();
    };
  }

  /**
   * Physically modeled Cast-Bronze Harbor Buoy Bell:
   * Uses the true minor-third tierce bronze partial series (0.5, 1.0, 1.183, 1.506, 2.0, 2.514, 3.011),
   * stereo wave-sway beating pairs, an iron-on-bronze clapper impact transient, and marine air lowpass.
   */
  private spawnHarborBellEvent(time: number, intensity: number, variant: LayerVariant): void {
    if (!this.ctx || !this.foghornOutGain || !this.whiteBuffer) return;
    const ctx = this.ctx;

    const strikes =
      variant === 'b'
        ? 1 // Slow heavy iron gong buoy tolls once per heavy swell
        : Math.random() < 0.42 + intensity * 0.28
          ? 2
          : 1;

    const primeFreq =
      variant === 'b'
        ? 238 + Math.random() * 24 // Deep heavy iron gong-buoy
        : variant === 'c'
          ? 430 + Math.random() * 40 // Far bay brass bell
          : 335 + Math.random() * 32; // Classic USCG cast-bronze navigation buoy bell

    // Authentic European/USCG cast-bronze bell partial ratios (minor-third tierce = 1.183!)
    const partials: {ratio: number; amp: number; decay: number; beatHz: number}[] =
      variant === 'b'
        ? [
            {ratio: 0.5, amp: 0.48, decay: 6.4, beatHz: 0.4},
            {ratio: 1.0, amp: 0.55, decay: 5.2, beatHz: 0.65},
            {ratio: 1.183, amp: 0.42, decay: 4.1, beatHz: 0.8},
            {ratio: 1.506, amp: 0.26, decay: 3.0, beatHz: 0.5},
            {ratio: 2.0, amp: 0.34, decay: 2.6, beatHz: 0.9},
            {ratio: 2.514, amp: 0.14, decay: 1.6, beatHz: 0},
          ]
        : [
            {ratio: 0.5, amp: 0.32, decay: 5.5, beatHz: 0.35},
            {ratio: 1.0, amp: 0.62, decay: 4.6, beatHz: 0.55},
            {ratio: 1.183, amp: 0.46, decay: 3.6, beatHz: 0.72},
            {ratio: 1.506, amp: 0.28, decay: 2.7, beatHz: 0.48},
            {ratio: 2.0, amp: 0.44, decay: 2.3, beatHz: 0.85},
            {ratio: 2.514, amp: 0.16, decay: 1.3, beatHz: 0},
            {ratio: 3.011, amp: 0.1, decay: 0.85, beatHz: 0},
          ];

    const pan = (Math.random() - 0.5) * 1.05;
    const bellBus = ctx.createGain();
    bellBus.gain.value = 1.0;

    // Marine distance air filter keeps the cast bronze warm and offshore
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = variant === 'c' ? 1280 : variant === 'b' ? 1450 : 1950;
    airFilter.Q.value = 0.6;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;

    bellBus.connect(airFilter);
    airFilter.connect(panner);
    panner.connect(this.foghornOutGain);

    for (let s = 0; s < strikes; s++) {
      const onset = time + s * (0.58 + Math.random() * 0.36);
      const strikeGain =
        (variant === 'c' ? 0.085 : 0.125 + intensity * 0.05) * (s === 0 ? 1.0 : 0.68);

      // 1. Iron clapper-on-bronze physical strike transient
      const clapperSrc = ctx.createBufferSource();
      clapperSrc.buffer = this.whiteBuffer;
      const clapperBp = ctx.createBiquadFilter();
      clapperBp.type = 'bandpass';
      clapperBp.frequency.value = primeFreq * 4.2;
      clapperBp.Q.value = 2.8;
      const clapperG = ctx.createGain();
      clapperG.gain.setValueAtTime(0.0001, onset);
      clapperG.gain.linearRampToValueAtTime(strikeGain * 1.15, onset + 0.003);
      clapperG.gain.exponentialRampToValueAtTime(0.0001, onset + 0.032);
      clapperSrc.connect(clapperBp);
      clapperBp.connect(clapperG);
      clapperG.connect(bellBus);
      clapperSrc.start(onset, Math.random() * 5, 0.04);

      // 2. Cast-bronze modal partials with realistic beating pairs
      for (const p of partials) {
        const freq = primeFreq * p.ratio;
        const decay = p.decay * (0.88 + Math.random() * 0.24);
        const amp = strikeGain * p.amp;

        const oscA = ctx.createOscillator();
        const gA = ctx.createGain();
        oscA.type = 'sine';
        oscA.frequency.value = freq;
        gA.gain.setValueAtTime(0.0001, onset);
        gA.gain.linearRampToValueAtTime(amp, onset + 0.006);
        gA.gain.exponentialRampToValueAtTime(0.0001, onset + decay);
        oscA.connect(gA);
        gA.connect(bellBus);
        oscA.start(onset);
        oscA.stop(onset + decay + 0.08);

        if (p.beatHz > 0) {
          const oscB = ctx.createOscillator();
          const gB = ctx.createGain();
          oscB.type = 'sine';
          oscB.frequency.value = freq + p.beatHz;
          gB.gain.setValueAtTime(0.0001, onset);
          gB.gain.linearRampToValueAtTime(amp * 0.62, onset + 0.009);
          gB.gain.exponentialRampToValueAtTime(0.0001, onset + decay * 0.94);
          oscB.connect(gB);
          gB.connect(bellBus);
          oscB.start(onset);
          oscB.stop(onset + decay + 0.08);
        }
      }
    }
  }
}
