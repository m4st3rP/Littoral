import {AudioTelemetry, LayerMixMap, LayerVariant, SoundLayerId} from '../types/soundscape';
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

/**
 * Real-time procedural coastal soundscape synthesizer built purely on Web Audio API.
 * Features off-thread AudioWorklet synthesis (Original Velvet Noise, Hansen sparse grit noise,
 * van den Doel rising-pitch Minnaert bubble pools), 6-layer hydro-acoustic ocean waves,
 * 4-layer surface-modeled rain, ISO 9613-1 air absorption, Dark Velvet Noise reverb,
 * and 100% offline non-repeating operation.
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
  private liquidWorklet: AudioWorkletNode | null = null;
  private workletBlobUrl: string | null = null;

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
    lowGain: GainNode;
    lowFilter: BiquadFilterNode;
    midGain: GainNode;
    midFilter: BiquadFilterNode;
    whistleGain: GainNode;
    whistleFilter: BiquadFilterNode;
    panner: StereoPannerNode;
  } | null = null;

  private gravelNodes: {
    outGain: GainNode;
    shingleGain: GainNode;
    shingleFilter: BiquadFilterNode;
    rattleGain: GainNode;
    rattleFilter: BiquadFilterNode;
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
      await this.initLiquidWorklet();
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
   */
  public auditionLayer(id: SoundLayerId): void {
    if (!this.ctx || !this.isRunning) return;
    const now = this.ctx.currentTime + 0.04;
    if (id === 'thunder') {
      this.spawnThunderEvent(now);
    } else if (id === 'birds') {
      this.spawnCoastalBirdEvent(now);
    } else if (id === 'foghorn') {
      const fi = this.mix.foghorn.intensity / 100;
      const v = this.mix.foghorn.variant || 'a';
      this.spawnFoghornEvent(now, fi, v);
      this.spawnHarborBellEvent(now + 1.4, fi, v);
    }
  }

  public dispose(): void {
    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
    this.isRunning = false;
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

  private setWorkletParam(name: string, value: number, now: number, tau = 0.16): void {
    if (!this.liquidWorklet) return;
    const param = this.liquidWorklet.parameters.get(name);
    if (param) {
      param.setTargetAtTime(value, now, tau);
    }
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

    // Warm soft-clipping brass transfer curve for realistic air-driven diaphone reeds
    const curveLen = 1024;
    const curve = new Float32Array(new ArrayBuffer(curveLen * 4));
    for (let i = 0; i < curveLen; i++) {
      const x = (i * 2) / curveLen - 1;
      curve[i] = Math.tanh(x * 2.15) * 0.92;
    }
    this.brassCurve = curve;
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
    this.thunderOutGain.connect(this.reverbNode);

    this.birdsOutGain = ctx.createGain();
    this.birdsOutGain.gain.value = 0;
    this.birdsOutGain.connect(this.masterHpf);
    this.birdsOutGain.connect(this.reverbNode);

    this.foghornOutGain = ctx.createGain();
    this.foghornOutGain.gain.value = 0;
    // Foghorns & harbor bells sit predominantly in open marine space (42% direct, 92% marine fog reverb)
    const fogDry = ctx.createGain();
    fogDry.gain.value = 0.42;
    const fogWet = ctx.createGain();
    fogWet.gain.value = 0.92;
    this.foghornOutGain.connect(fogDry);
    fogDry.connect(this.masterHpf);
    this.foghornOutGain.connect(fogWet);
    fogWet.connect(this.reverbNode);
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
    baseBedGain.connect(outGain);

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
    swellGain.connect(outGain); // Wide stereo far-field bed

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

    outGain.connect(this.masterHpf!);
    const windRevSend = ctx.createGain();
    windRevSend.gain.value = 0.24;
    outGain.connect(windRevSend);
    windRevSend.connect(this.reverbNode!);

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

    // Pure shoreline shingle & stone drag (no high-frequency foam fizz — foam stays in Ocean Waves)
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

    // Lower-mid tumbling stone body bed for tactile gravel/cobble weight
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

    outGain.connect(this.masterHpf!);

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

    // 3. Wind master level
    if (this.windNodes) {
      const wi = this.mix.wind;
      this.windNodes.outGain.gain.setTargetAtTime(toGain(wi.enabled, wi.level, 0.72), now, tau);
    }

    // 4. Shoreline Gravel per variant (pure rolling stones & shingle, zero foam fizz)
    if (this.gravelNodes) {
      const g = this.mix.gravel;
      const gi = g.intensity / 100;
      const v = g.variant || 'a';
      this.gravelNodes.outGain.gain.setTargetAtTime(toGain(g.enabled, g.level, 0.72), now, tau);

      if (v === 'b') {
        // Pebble Beach: smooth medium rounded stones clicking and rolling
        this.gravelNodes.shingleFilter.frequency.setTargetAtTime(1220 - gi * 440, now, tau);
        this.gravelNodes.shingleFilter.Q.setTargetAtTime(1.65, now, tau);
        this.gravelNodes.rattleFilter.frequency.setTargetAtTime(680 - gi * 210, now, tau);
      } else if (v === 'c') {
        // Cove Cobbles: deeper heavy stones tumbling in undertow
        this.gravelNodes.shingleFilter.frequency.setTargetAtTime(840 - gi * 360, now, tau);
        this.gravelNodes.shingleFilter.Q.setTargetAtTime(1.45, now, tau);
        this.gravelNodes.rattleFilter.frequency.setTargetAtTime(460 - gi * 170, now, tau);
      } else {
        // Shingle Wash (A): fine shifting beach shingle
        this.gravelNodes.shingleFilter.frequency.setTargetAtTime(1580 - gi * 560, now, tau);
        this.gravelNodes.shingleFilter.Q.setTargetAtTime(1.3, now, tau);
        this.gravelNodes.rattleFilter.frequency.setTargetAtTime(860 - gi * 260, now, tau);
      }
    }

    if (this.thunderOutGain) {
      const th = this.mix.thunder;
      this.thunderOutGain.gain.setTargetAtTime(toGain(th.enabled, th.level, 0.96), now, tau);
    }

    if (this.birdsOutGain) {
      const b = this.mix.birds;
      this.birdsOutGain.gain.setTargetAtTime(toGain(b.enabled, b.level, 0.56), now, tau);
    }

    if (this.foghornOutGain) {
      const f = this.mix.foghorn;
      this.foghornOutGain.gain.setTargetAtTime(toGain(f.enabled, f.level, 0.76), now, tau);
    }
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
    } else {
      this.setWorkletParam('waveBubbleRate', 0, now, 0.12);
      this.setWorkletParam('waveBubbleGain', 0, now, 0.12);
    }

    // 2. Organic Wind (A: Open Breeze, B: Dune Reeds, C: Deep Draft)
    const windCfg = this.mix.wind;
    const windI = windCfg.intensity / 100;
    const windCurve = Math.pow(windI, 1.35);
    const windVar: LayerVariant = windCfg.variant || 'a';
    const gustRaw =
      0.5 +
      0.24 * Math.sin(t * 0.213) +
      0.16 * Math.sin(t * 0.371 + 1.4) +
      0.1 * Math.sin(t * 0.617 + 2.9);
    const gustShaped = Math.pow(Math.max(0, Math.min(1, gustRaw)), 1.55 - windI * 0.6);
    this.telemetry.gustEnergy = gustShaped * (0.15 + windI * 0.85);

    if (this.windNodes && windCfg.enabled) {
      let lowFreq = 95 + windI * 195 + gustShaped * (22 + windI * 250);
      let midFreq = 220 + windI * 440 + gustShaped * (45 + windI * 525);
      let whistleFreq = 500 + windI * 460 + gustShaped * (140 + windI * 310);
      const lowQ = 0.7 + windI * 0.85;
      const midQ = 0.85 + windI * 1.55;

      let lowG = 0.045 + windCurve * 0.22 + gustShaped * (0.045 + Math.pow(windI, 1.15) * 0.72);
      let midG = 0.012 + windCurve * 0.11 + gustShaped * (0.02 + Math.pow(windI, 1.2) * 0.54);
      let whistleG = Math.max(0, windI - 0.32) * Math.pow(gustShaped, 1.9) * 0.22;

      if (windVar === 'b') {
        // Dune Reeds: gentle distant grass whisper at 0%, airy brush rustle in gusts
        lowFreq *= 1.18;
        midFreq = 460 + windI * 940 + gustShaped * (90 + windI * 810);
        midG *= 1.25;
        lowG *= 0.62;
        whistleG *= 0.45;
      } else if (windVar === 'c') {
        // Deep Draft: ultra-soft barometric air at 0%, deep cliff draft in storms, no whistle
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

    // 4. Wave-coupled Shoreline Gravel (A: Shingle Wash, B: Pebble Beach, C: Cove Cobbles — pure stone, no foam)
    const gravelCfg = this.mix.gravel;
    const gravelI = gravelCfg.intensity / 100;
    const gravelVar: LayerVariant = gravelCfg.variant || 'a';
    if (this.gravelNodes && gravelCfg.enabled) {
      const drive = wavesCfg.enabled
        ? backwashEnergy
        : 0.4 + 0.4 * Math.sin(t * 0.58) * Math.sin(t * 0.23 + 0.7);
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

    // 5. Thunder
    const thunderCfg = this.mix.thunder;
    if (thunderCfg.enabled && thunderCfg.level > 0 && now >= this.nextThunderAt) {
      this.spawnThunderEvent(now);
      const ti = thunderCfg.intensity / 100;
      const minGap = 24 - ti * 17.5;
      const maxGap = 48 - ti * 31;
      this.nextThunderAt = now + minGap + Math.random() * Math.max(4, maxGap - minGap);
    }

    // 6. Birds
    const birdsCfg = this.mix.birds;
    if (birdsCfg.enabled && birdsCfg.level > 0 && now >= this.nextBirdAt) {
      this.spawnCoastalBirdEvent(now);
      const bi = birdsCfg.intensity / 100;
      const spacingBase = bi > 0.68 ? 11 + bi * 12 : 9.5 - bi * 4.2;
      this.nextBirdAt = now + spacingBase + Math.random() * 11;
    }

    // 7. Realistic Foghorn & Cast-Bronze Harbor Bells
    const fogCfg = this.mix.foghorn;
    if (fogCfg.enabled && fogCfg.level > 0) {
      const fi = fogCfg.intensity / 100;
      const fogVar: LayerVariant = fogCfg.variant || 'a';
      if (now >= this.nextFoghornAt) {
        this.spawnFoghornEvent(now, fi, fogVar);
        const minGap = 24 - fi * 11;
        const maxGap = 44 - fi * 18;
        this.nextFoghornAt = now + minGap + Math.random() * (maxGap - minGap);
      }
      if (now >= this.nextBellAt) {
        this.spawnHarborBellEvent(now, fi, fogVar);
        const minGap = 7.5 - fi * 3.8;
        const maxGap = 16 - fi * 7.5;
        this.nextBellAt = now + minGap + Math.random() * Math.max(2.5, maxGap - minGap);
      }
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

  private spawnThunderEvent(time: number): void {
    if (!this.ctx || !this.thunderOutGain || !this.brownBufferA || !this.pinkBufferA) return;
    const ctx = this.ctx;
    const intensity = this.mix.thunder.intensity / 100;
    const variant: LayerVariant = this.mix.thunder.variant || 'a';

    this.telemetry.lightningFlash = Math.min(
      1,
      (variant === 'c' ? 0.22 : 0.38) + intensity * 0.62,
    );
    this.telemetry.lastThunderAt = performance.now();

    const arrivalDelay = variant === 'b' ? 0.08 : (1 - intensity) * 1.1 + 0.14;
    const start = time + arrivalDelay;
    const pan = (Math.random() - 0.5) * 1.15;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.thunderOutGain);

    // Upper-cloud crackle for Cloud Crack (B) or intense Barometric Roll (A)
    if ((variant === 'b' && intensity > 0.15) || (variant === 'a' && intensity > 0.48)) {
      const crackSrc = ctx.createBufferSource();
      crackSrc.buffer = this.pinkBufferA;
      const crackFilter = ctx.createBiquadFilter();
      crackFilter.type = 'bandpass';
      crackFilter.frequency.setValueAtTime(
        (variant === 'b' ? 380 : 240) + intensity * 460,
        start,
      );
      crackFilter.frequency.exponentialRampToValueAtTime(95, start + 1.5);
      crackFilter.Q.value = 0.85;

      const crackGain = ctx.createGain();
      const crackPeak =
        variant === 'b' ? 0.32 + intensity * 0.65 : (intensity - 0.42) * 0.78;
      crackGain.gain.setValueAtTime(0.0001, start);
      crackGain.gain.linearRampToValueAtTime(crackPeak, start + 0.06);
      crackGain.gain.exponentialRampToValueAtTime(0.0001, start + 1.9);

      crackSrc.connect(crackFilter);
      crackFilter.connect(crackGain);
      crackGain.connect(panner);
      crackSrc.start(start, Math.random() * 6, 2.05);
    }

    const rolls = variant === 'c' ? 4 : 3 + Math.floor(Math.random() * 3);
    for (let r = 0; r < rolls; r++) {
      const offset = start + r * (0.65 + Math.random() * 1.05);
      const dur = (variant === 'c' ? 3.2 : 2.4) + Math.random() * 3.4;
      const src = ctx.createBufferSource();
      src.buffer = this.brownBufferA;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const baseCut = variant === 'c' ? 54 + intensity * 42 : 70 + intensity * 96;
      const cutoff = baseCut * Math.pow(0.84, r);
      lp.frequency.setValueAtTime(cutoff * 1.22, offset);
      lp.frequency.exponentialRampToValueAtTime(Math.max(36, cutoff * 0.55), offset + dur);

      const g = ctx.createGain();
      const peak =
        (variant === 'c' ? 0.42 : 0.48 + intensity * 0.62) *
        Math.pow(0.76, r) *
        (0.75 + Math.random() * 0.4);
      g.gain.setValueAtTime(0.0001, offset);
      g.gain.linearRampToValueAtTime(peak, offset + 0.35 + Math.random() * 0.35);
      g.gain.exponentialRampToValueAtTime(0.0001, offset + dur);

      src.connect(lp);
      lp.connect(g);
      g.connect(panner);
      src.start(offset, Math.random() * 9, dur + 0.15);
    }
  }

  /**
   * Realistic Coastal Bird & Seagull Syrinx Synthesizer:
   * Uses authentic lower gull fundamentals (580-860Hz) with rich harmonic partials,
   * turbulent raspy syrinx breath noise, dual parallel vocal-tract formants (F1 ~1.3kHz, F2 ~2.6kHz),
   * ragged vocal-fold AM roughness, and open-air distance filtering so calls sound like real seabirds
   * over the water instead of electronic oscillator whistles.
   */
  private spawnCoastalBirdEvent(time: number): void {
    if (!this.ctx || !this.birdsOutGain || !this.pinkBufferA || !this.brassCurve) return;
    const ctx = this.ctx;
    const intensity = this.mix.birds.intensity / 100;
    const variant: LayerVariant = this.mix.birds.variant || 'a';

    const pan = (Math.random() - 0.5) * (variant === 'c' ? 1.55 : 1.35);
    const distanceAtten =
      variant === 'c' ? 0.36 + Math.random() * 0.3 : 0.5 + Math.random() * 0.45;

    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    panner.connect(this.birdsOutGain);

    // Helper: Synthesize one realistic raspy gull cry ("kyow" / "ha")
    const spawnGullCry = (
      onset: number,
      dur: number,
      fStart: number,
      fPeak: number,
      fEnd: number,
      peakTimeRatio: number,
      gainScale: number,
      farMuffle: boolean,
    ) => {
      // Bright open-sky vocal tract: dual higher formants + crisp air shelf + clean harmonic sparkle
      const syrinxSum = ctx.createGain();
      syrinxSum.gain.value = 0.85;

      const shaper = ctx.createWaveShaper();
      shaper.curve = this.brassCurve!;

      const f1 = ctx.createBiquadFilter();
      f1.type = 'bandpass';
      f1.frequency.setValueAtTime(1850 + Math.random() * 340, onset);
      f1.frequency.linearRampToValueAtTime(1480, onset + dur);
      f1.Q.value = 2.4;

      const f2 = ctx.createBiquadFilter();
      f2.type = 'bandpass';
      f2.frequency.setValueAtTime(3550 + Math.random() * 580, onset);
      f2.frequency.linearRampToValueAtTime(2850, onset + dur);
      f2.Q.value = 2.8;

      const airHp = ctx.createBiquadFilter();
      airHp.type = 'highpass';
      airHp.frequency.value = 880;

      const brightShelf = ctx.createBiquadFilter();
      brightShelf.type = 'highshelf';
      brightShelf.frequency.value = 2900;
      brightShelf.gain.value = farMuffle ? 2.5 : 5.5;

      const airLp = ctx.createBiquadFilter();
      airLp.type = 'lowpass';
      airLp.frequency.value = (farMuffle ? 4600 : 6800) - intensity * 800;

      // Subtle organic breeze shimmer instead of heavy low rasp
      const raspOsc = ctx.createOscillator();
      const raspDepth = ctx.createGain();
      raspOsc.type = 'sine';
      raspOsc.frequency.value = 28 + Math.random() * 14;
      raspDepth.gain.value = 0.08;

      const envGain = ctx.createGain();
      const peakAmp = 0.24 * distanceAtten * gainScale;
      envGain.gain.setValueAtTime(0.0001, onset);
      envGain.gain.linearRampToValueAtTime(
        peakAmp,
        onset + dur * Math.max(0.08, peakTimeRatio * 0.7),
      );
      envGain.gain.setValueAtTime(
        peakAmp * 0.88,
        onset + dur * Math.min(0.65, peakTimeRatio + 0.14),
      );
      envGain.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

      raspOsc.connect(raspDepth);
      raspDepth.connect(envGain.gain);

      syrinxSum.connect(shaper);
      shaper.connect(f1);
      shaper.connect(f2);
      f1.connect(airHp);
      f2.connect(airHp);
      airHp.connect(brightShelf);
      brightShelf.connect(airLp);
      airLp.connect(envGain);
      envGain.connect(panner);

      // Dual slightly detuned bright syrinx membranes
      const membraneRatios = [1.0, 1.005];
      for (const ratio of membraneRatios) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(fStart * ratio, onset);
        osc.frequency.exponentialRampToValueAtTime(fPeak * ratio, onset + dur * peakTimeRatio);
        osc.frequency.exponentialRampToValueAtTime(fEnd * ratio, onset + dur);

        const og = ctx.createGain();
        og.gain.value = 0.48;
        osc.connect(og);
        og.connect(syrinxSum);
        osc.start(onset);
        osc.stop(onset + dur + 0.05);
      }

      // Bright airy breath noise in the upper gull sheen band
      const breathSrc = ctx.createBufferSource();
      breathSrc.buffer = this.pinkBufferA!;
      const breathBp = ctx.createBiquadFilter();
      breathBp.type = 'bandpass';
      breathBp.frequency.value = 3400 + Math.random() * 900;
      breathBp.Q.value = 1.2;
      const breathG = ctx.createGain();
      breathG.gain.value = 0.34;
      breathSrc.connect(breathBp);
      breathBp.connect(breathG);
      breathG.connect(syrinxSum);
      breathSrc.start(onset, Math.random() * 6, dur + 0.04);

      raspOsc.start(onset);
      raspOsc.stop(onset + dur + 0.05);
    };

    // Variant B: Bright coastal Laughing Gull descending phrases
    if (variant === 'b') {
      const base = 1040 + Math.random() * 190;
      const barks = 4 + Math.floor(Math.random() * 3);
      let cursor = time;
      for (let i = 0; i < barks; i++) {
        const isFirst = i === 0;
        const dur = isFirst ? 0.34 + Math.random() * 0.09 : 0.14 + Math.random() * 0.05;
        const pitchDrop = Math.pow(0.93, i);
        spawnGullCry(
          cursor,
          dur,
          base * 0.88 * pitchDrop,
          base * 1.2 * pitchDrop,
          base * 0.72 * pitchDrop,
          0.25,
          1 - i * 0.09,
          false,
        );
        cursor += dur + (isFirst ? 0.13 : 0.07 + Math.random() * 0.035);
      }
      return;
    }

    // Variant C: Bright shoreline sandpiper peeps or bright distant gull
    if (variant === 'c' && Math.random() < 0.48) {
      const peeps = 3 + Math.floor(Math.random() * 3);
      const base = 3350 + Math.random() * 750;
      for (let i = 0; i < peeps; i++) {
        const onset = time + i * (0.17 + Math.random() * 0.06);
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 6200;

        osc.type = 'sine';
        osc.frequency.setValueAtTime(base * 0.94, onset);
        osc.frequency.exponentialRampToValueAtTime(base * 1.18, onset + 0.042);
        osc.frequency.exponentialRampToValueAtTime(base * 0.9, onset + 0.11);

        g.gain.setValueAtTime(0.0001, onset);
        g.gain.linearRampToValueAtTime(0.085 * distanceAtten * (1 - i * 0.09), onset + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, onset + 0.12);

        osc.connect(lp);
        lp.connect(g);
        g.connect(panner);
        osc.start(onset);
        osc.stop(onset + 0.14);
      }
      return;
    }

    // Variant A (Bright Herring Gull cries) & Variant C far bay gull
    const base = 960 + Math.random() * 240;
    const count = variant === 'c' ? 1 : Math.random() < 0.45 ? 1 : 2;
    let cursor = time;
    for (let c = 0; c < count; c++) {
      const dur = 0.48 + Math.random() * 0.28;
      const pitchShift = c === 0 ? 1.0 : 0.95;
      spawnGullCry(
        cursor,
        dur,
        base * 0.82 * pitchShift,
        base * 1.24 * pitchShift,
        base * 0.64 * pitchShift,
        0.22,
        1 - c * 0.16,
        variant === 'c',
      );
      cursor += dur + 0.32 + Math.random() * 0.22;
    }
  }

  /**
   * Physically inspired Marine Foghorn synthesizer:
   * Combines soft-clipped brass reed harmonics, pressurized compressed-air breath noise,
   * cast-iron horn body formant resonance, double-cascaded 24dB/oct fog distance filtering,
   * turbulent air flutter, and authentic diaphone valve-drop tail.
   */
  private spawnFoghornEvent(time: number, intensity: number, variant: LayerVariant): void {
    if (!this.ctx || !this.foghornOutGain || !this.pinkBufferA || !this.brassCurve) return;
    const ctx = this.ctx;

    const dur = variant === 'b' ? 4.2 + Math.random() * 1.4 : 3.4 + Math.random() * 1.2;
    const baseFreq =
      variant === 'b'
        ? 76 + Math.random() * 10 // Heavy North Atlantic deep twin-horn
        : variant === 'c'
          ? 110 + Math.random() * 12 // Distant offshore channel tyfon
          : 94 + Math.random() * 12; // Classic lighthouse diaphone

    // Shared brass reed bus -> warm tanh saturation -> horn formant -> 24dB/oct fog distance filter
    const reedBus = ctx.createGain();
    reedBus.gain.value = 0.72;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.brassCurve;
    shaper.oversample = '2x';

    const hornBody = ctx.createBiquadFilter();
    hornBody.type = 'peaking';
    hornBody.frequency.value = baseFreq * 2.4;
    hornBody.Q.value = 2.2;
    hornBody.gain.value = 6.5;

    // Double-cascaded lowpass eliminates all synthetic digital buzz, leaving dark marine fog warmth
    const fogLp1 = ctx.createBiquadFilter();
    fogLp1.type = 'lowpass';
    fogLp1.frequency.value = variant === 'c' ? 290 : variant === 'b' ? 350 : 410 + intensity * 65;
    fogLp1.Q.value = 0.7;

    const fogLp2 = ctx.createBiquadFilter();
    fogLp2.type = 'lowpass';
    fogLp2.frequency.value = variant === 'c' ? 360 : 480 + intensity * 80;
    fogLp2.Q.value = 0.6;

    // Turbulent compressed-air amplitude flutter (~6Hz subtle reed breath)
    const flutterLfo = ctx.createOscillator();
    const flutterDepth = ctx.createGain();
    flutterLfo.frequency.value = 5.4 + Math.random() * 2.2;
    flutterDepth.gain.value = 0.045;

    const envGain = ctx.createGain();
    const peak = (variant === 'c' ? 0.24 : 0.34) + intensity * 0.12;
    envGain.gain.setValueAtTime(0.0001, time);
    envGain.gain.linearRampToValueAtTime(peak, time + 0.34);
    envGain.gain.setValueAtTime(peak * 0.94, time + dur * 0.8);
    envGain.gain.exponentialRampToValueAtTime(0.0001, time + dur + 0.55);

    flutterLfo.connect(flutterDepth);
    flutterDepth.connect(envGain.gain);

    const panner = ctx.createStereoPanner();
    panner.pan.value = -0.35 + Math.random() * 0.7;

    reedBus.connect(shaper);
    shaper.connect(hornBody);
    hornBody.connect(fogLp1);
    fogLp1.connect(fogLp2);
    fogLp2.connect(envGain);
    envGain.connect(panner);
    panner.connect(this.foghornOutGain);

    // Helper to build one realistic horn tone (fundamental + 2nd + 3rd warm reed harmonics)
    const addHornVoice = (freq: number, voiceGain: number, hasDiaphoneGrunt: boolean) => {
      const harmonicRatios = [1.0, 2.0, 3.0, 4.0];
      const harmonicAmps = [1.0, 0.58, 0.34, 0.15];
      for (let h = 0; h < harmonicRatios.length; h++) {
        const osc = ctx.createOscillator();
        const hg = ctx.createGain();
        osc.type = 'sine';
        const f = freq * harmonicRatios[h] * (1 + (Math.random() - 0.5) * 0.003);

        // Air-pressure build glide at onset
        osc.frequency.setValueAtTime(f * 0.965, time);
        osc.frequency.exponentialRampToValueAtTime(f, time + 0.28);

        if (hasDiaphoneGrunt) {
          // Authentic two-tone diaphone piston cutoff drop
          osc.frequency.setValueAtTime(f, time + dur * 0.76);
          osc.frequency.exponentialRampToValueAtTime(f * 0.785, time + dur * 0.96);
        } else {
          osc.frequency.setValueAtTime(f, time + dur * 0.82);
          osc.frequency.exponentialRampToValueAtTime(f * 0.97, time + dur + 0.35);
        }

        hg.gain.value = harmonicAmps[h] * voiceGain;
        osc.connect(hg);
        hg.connect(reedBus);
        osc.start(time);
        osc.stop(time + dur + 0.65);
      }
    };

    if (variant === 'b') {
      // Twin-Horn Lighthouse: classic deep beating fog chord (root + rich maritime fifth / minor detune)
      addHornVoice(baseFreq, 0.45, false);
      addHornVoice(baseFreq * 1.495, 0.32, false);
    } else if (variant === 'c') {
      // Distant single-tone offshore tyfon
      addHornVoice(baseFreq, 0.52, false);
    } else {
      // Variant A: Classic lighthouse Diaphone with authentic downward grunt tail
      addHornVoice(baseFreq, 0.55, true);
    }

    // Compressed-air breath noise rushing through the horn throat
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = this.pinkBufferA;
    const airBp = ctx.createBiquadFilter();
    airBp.type = 'bandpass';
    airBp.frequency.value = baseFreq * 3.1;
    airBp.Q.value = 1.6;
    const airGain = ctx.createGain();
    airGain.gain.setValueAtTime(0.0001, time);
    airGain.gain.linearRampToValueAtTime(0.18, time + 0.25);
    airGain.gain.setValueAtTime(0.14, time + dur * 0.8);
    airGain.gain.exponentialRampToValueAtTime(0.0001, time + dur + 0.3);
    airSrc.connect(airBp);
    airBp.connect(airGain);
    airGain.connect(fogLp1);
    airSrc.start(time, Math.random() * 6, dur + 0.45);

    flutterLfo.start(time);
    flutterLfo.stop(time + dur + 0.65);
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
