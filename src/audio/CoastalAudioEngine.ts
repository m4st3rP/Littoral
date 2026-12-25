import {AudioTelemetry, LayerMixMap, LayerVariant, SoundLayerId} from '../types/soundscape';

interface WaveEventState {
  startTime: number;
  duration: number;
  peakRatio: number;
  amplitude: number;
  pan: number;
  plunged: boolean;
}

/**
 * Real-time procedural coastal soundscape synthesizer built purely on Web Audio API.
 * Features three distinct acoustic engine variants (A / B / C) per layer, wind-free
 * hydraulic wave synthesis, physically modeled compressed-air marine foghorns and
 * cast-bronze minor-third buoy bells, and 100% offline non-repeating operation.
 */
export class CoastalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private brassCurve: Float32Array<ArrayBuffer> | null = null;

  // Prime-length decorrelated stereo noise buffers
  private pinkBufferA: AudioBuffer | null = null;
  private pinkBufferB: AudioBuffer | null = null;
  private brownBufferA: AudioBuffer | null = null;
  private brownBufferB: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;

  // Continuous layer nodes
  private wavesNodes: {
    outGain: GainNode;
    swellGain: GainNode;
    swellFilter: BiquadFilterNode;
    crestGain: GainNode;
    crestFilter: BiquadFilterNode;
    crestNotch: BiquadFilterNode;
    sprayGain: GainNode;
    sprayFilter: BiquadFilterNode;
    panner: StereoPannerNode;
    baseBedGain: GainNode;
  } | null = null;

  private rainNodes: {
    outGain: GainNode;
    bedGainA: GainNode;
    bedFilterA: BiquadFilterNode;
    bedGainB: GainNode;
    bedFilterB: BiquadFilterNode;
    hissGain: GainNode;
    hissFilter: BiquadFilterNode;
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
    fizzGain: GainNode;
    fizzFilter: BiquadFilterNode;
    shingleGain: GainNode;
    shingleFilter: BiquadFilterNode;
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

  public async start(): Promise<void> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx({latencyHint: 'playback'});
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (!this.isInitialized) {
      this.buildBuffers();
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
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore stopped sources
      }
    }
    this.activeSources = [];
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.isInitialized = false;
  }

  private buildBuffers(): void {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;

    this.pinkBufferA = this.createPinkNoiseBuffer(sr, 13.1);
    this.pinkBufferB = this.createPinkNoiseBuffer(sr, 19.3);
    this.brownBufferA = this.createBrownNoiseBuffer(sr, 17.7);
    this.brownBufferB = this.createBrownNoiseBuffer(sr, 23.9);
    this.whiteBuffer = this.createWhiteNoiseBuffer(sr, 11.3);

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

  private createCoastalReverbImpulse(): AudioBuffer {
    const sr = this.ctx!.sampleRate;
    const duration = 3.8;
    const length = Math.floor(sr * duration);
    const impulse = this.ctx!.createBuffer(2, length, sr);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, 2.55) * (0.18 + 0.82 * Math.min(1, (i / sr) * 14));
        const raw = (Math.random() * 2 - 1) * env;
        // Progressive humid marine-air absorption darkens long horizon reflections
        const alpha = 0.055 + (1 - t) * 0.18;
        lp += alpha * (raw - lp);
        data[i] = lp * 0.9;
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

    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -9;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 3.5;
    this.compressor.attack.value = 0.015;
    this.compressor.release.value = 0.25;

    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = this.fadeMultiplier;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    this.compressor.connect(this.fadeGain);
    this.fadeGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this.createCoastalReverbImpulse();
    this.reverbSendGain = ctx.createGain();
    this.reverbSendGain.gain.value = 0.48;
    this.reverbNode.connect(this.reverbSendGain);
    this.reverbSendGain.connect(this.compressor);

    this.buildWavesLayer();
    this.buildRainLayer();
    this.buildWindLayer();
    this.buildGravelLayer();

    this.thunderOutGain = ctx.createGain();
    this.thunderOutGain.gain.value = 0;
    this.thunderOutGain.connect(this.compressor);
    this.thunderOutGain.connect(this.reverbNode);

    this.birdsOutGain = ctx.createGain();
    this.birdsOutGain.gain.value = 0;
    this.birdsOutGain.connect(this.compressor);
    this.birdsOutGain.connect(this.reverbNode);

    this.foghornOutGain = ctx.createGain();
    this.foghornOutGain.gain.value = 0;
    // Foghorns & harbor bells sit predominantly in open marine space (38% direct, 85% marine fog reverb)
    const fogDry = ctx.createGain();
    fogDry.gain.value = 0.42;
    const fogWet = ctx.createGain();
    fogWet.gain.value = 0.92;
    this.foghornOutGain.connect(fogDry);
    fogDry.connect(this.compressor);
    this.foghornOutGain.connect(fogWet);
    fogWet.connect(this.reverbNode);
  }

  /**
   * Restored continuous multi-band Ocean Waves engine:
   * Combines a deep ocean horizon bed, low-passed brown swell body, sweeping pink surf crest,
   * and delicate breaking white-water spray across stereo.
   */
  private buildWavesLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    panner.connect(outGain);

    // Continuous deep ocean horizon bed
    const bedSrc = this.createLoopingSource(this.brownBufferB!, 0.92);
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = 175;
    const baseBedGain = ctx.createGain();
    baseBedGain.gain.value = 0.24;
    bedSrc.connect(bedFilter);
    bedFilter.connect(baseBedGain);
    baseBedGain.connect(outGain);

    // Swell body (low brown noise)
    const swellSrc = this.createLoopingSource(this.brownBufferA!, 1.0);
    const swellFilter = ctx.createBiquadFilter();
    swellFilter.type = 'lowpass';
    swellFilter.frequency.value = 220;
    swellFilter.Q.value = 0.9;
    const swellGain = ctx.createGain();
    swellGain.gain.value = 0.1;
    swellSrc.connect(swellFilter);
    swellFilter.connect(swellGain);
    swellGain.connect(panner);

    // Surf crest & wash (pink noise -> configurable bandpass/lowpass + hollow-wind notch)
    const crestSrc = this.createLoopingSource(this.pinkBufferA!, 1.0);
    const crestFilter = ctx.createBiquadFilter();
    crestFilter.type = 'bandpass';
    crestFilter.frequency.value = 460;
    crestFilter.Q.value = 0.65;
    const crestNotch = ctx.createBiquadFilter();
    crestNotch.type = 'peaking';
    crestNotch.frequency.value = 580;
    crestNotch.Q.value = 1.1;
    crestNotch.gain.value = 0;
    const crestGain = ctx.createGain();
    crestGain.gain.value = 0.05;
    crestSrc.connect(crestFilter);
    crestFilter.connect(crestNotch);
    crestNotch.connect(crestGain);
    crestGain.connect(panner);

    // Breaking spray shimmer (white noise)
    const spraySrc = this.createLoopingSource(this.whiteBuffer!, 1.0);
    const sprayFilter = ctx.createBiquadFilter();
    sprayFilter.type = 'highpass';
    sprayFilter.frequency.value = 2100;
    const sprayGain = ctx.createGain();
    sprayGain.gain.value = 0.005;
    spraySrc.connect(sprayFilter);
    sprayFilter.connect(sprayGain);
    sprayGain.connect(panner);

    outGain.connect(this.compressor!);
    const waveRevSend = ctx.createGain();
    waveRevSend.gain.value = 0.18;
    outGain.connect(waveRevSend);
    waveRevSend.connect(this.reverbNode!);

    this.wavesNodes = {
      outGain,
      swellGain,
      swellFilter,
      crestGain,
      crestFilter,
      crestNotch,
      sprayGain,
      sprayFilter,
      panner,
      baseBedGain,
    };
  }

  private buildRainLayer(): void {
    const ctx = this.ctx!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    const srcA = this.createLoopingSource(this.pinkBufferB!, 1.04);
    const bedFilterA = ctx.createBiquadFilter();
    bedFilterA.type = 'bandpass';
    bedFilterA.frequency.value = 1800;
    bedFilterA.Q.value = 0.55;
    const bedGainA = ctx.createGain();
    bedGainA.gain.value = 0.45;
    srcA.connect(bedFilterA);
    bedFilterA.connect(bedGainA);
    bedGainA.connect(outGain);

    const srcB = this.createLoopingSource(this.pinkBufferA!, 0.87);
    const bedFilterB = ctx.createBiquadFilter();
    bedFilterB.type = 'lowpass';
    bedFilterB.frequency.value = 950;
    const bedGainB = ctx.createGain();
    bedGainB.gain.value = 0.25;
    srcB.connect(bedFilterB);
    bedFilterB.connect(bedGainB);
    bedGainB.connect(outGain);

    const srcC = this.createLoopingSource(this.whiteBuffer!, 1.02);
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'highpass';
    hissFilter.frequency.value = 3800;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.08;
    srcC.connect(hissFilter);
    hissFilter.connect(hissGain);
    hissGain.connect(outGain);

    outGain.connect(this.compressor!);

    this.rainNodes = {
      outGain,
      bedGainA,
      bedFilterA,
      bedGainB,
      bedFilterB,
      hissGain,
      hissFilter,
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

    outGain.connect(this.compressor!);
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

    const fizzSrc = this.createLoopingSource(this.whiteBuffer!, 1.15);
    const fizzFilter = ctx.createBiquadFilter();
    fizzFilter.type = 'bandpass';
    fizzFilter.frequency.value = 5400;
    fizzFilter.Q.value = 0.9;
    const fizzGain = ctx.createGain();
    fizzGain.gain.value = 0.02;
    fizzSrc.connect(fizzFilter);
    fizzFilter.connect(fizzGain);
    fizzGain.connect(outGain);

    const shingleSrc = this.createLoopingSource(this.pinkBufferB!, 1.21);
    const shingleFilter = ctx.createBiquadFilter();
    shingleFilter.type = 'bandpass';
    shingleFilter.frequency.value = 1350;
    shingleFilter.Q.value = 1.2;
    const shingleGain = ctx.createGain();
    shingleGain.gain.value = 0.02;
    shingleSrc.connect(shingleFilter);
    shingleFilter.connect(shingleGain);
    shingleGain.connect(outGain);

    outGain.connect(this.compressor!);

    this.gravelNodes = {
      outGain,
      fizzGain,
      fizzFilter,
      shingleGain,
      shingleFilter,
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
      this.wavesNodes.outGain.gain.setTargetAtTime(toGain(w.enabled, w.level, 0.92), now, tau);

      if (v === 'b') {
        // Flat-Foam Surf: switch from windy bandpass sweep to flat broadband lowpass + hollow-wind notch
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.45, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-7.5, now, tau);
        this.wavesNodes.baseBedGain.gain.setTargetAtTime(0.08 + wi * 0.14, now, tau);
        this.wavesNodes.sprayFilter.frequency.setTargetAtTime(2700, now, tau);
      } else if (v === 'c') {
        // Crisp Swash: flat broadband surf + quiet troughs + bright sparkling shoreline fizz
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.42, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-9.0, now, tau);
        this.wavesNodes.baseBedGain.gain.setTargetAtTime(0.03 + wi * 0.07, now, tau);
        this.wavesNodes.sprayFilter.frequency.setTargetAtTime(3200, now, tau);
      } else {
        // Original Surf (A): exact baseline engine
        this.wavesNodes.crestFilter.type = 'bandpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.65, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(0, now, tau);
        this.wavesNodes.baseBedGain.gain.setTargetAtTime(0.14 + wi * 0.28, now, tau);
        this.wavesNodes.sprayFilter.frequency.setTargetAtTime(2100, now, tau);
      }
    }

    // 2. Rain parameters per variant
    if (this.rainNodes) {
      const r = this.mix.rain;
      const ri = r.intensity / 100;
      const v = r.variant || 'a';
      this.rainNodes.outGain.gain.setTargetAtTime(toGain(r.enabled, r.level, 0.62), now, tau);

      if (v === 'b') {
        // Velvet Mist: softer, warmer coastal drizzle
        this.rainNodes.bedFilterA.frequency.setTargetAtTime(1100 + ri * 1050, now, tau);
        this.rainNodes.bedFilterB.frequency.setTargetAtTime(420 + ri * 580, now, tau);
        this.rainNodes.bedGainB.gain.setTargetAtTime(0.06 + ri * 0.26, now, tau);
        this.rainNodes.hissFilter.frequency.setTargetAtTime(5200 - ri * 1200, now, tau);
        this.rainNodes.hissGain.gain.setTargetAtTime(0.03 + ri * 0.1, now, tau);
      } else if (v === 'c') {
        // Deck Patter: warmer mid-low resonant rain body
        this.rainNodes.bedFilterA.frequency.setTargetAtTime(980 + ri * 1200, now, tau);
        this.rainNodes.bedFilterB.frequency.setTargetAtTime(680 + ri * 1150, now, tau);
        this.rainNodes.bedGainB.gain.setTargetAtTime(0.18 + ri * 0.48, now, tau);
        this.rainNodes.hissFilter.frequency.setTargetAtTime(4200 - ri * 1300, now, tau);
        this.rainNodes.hissGain.gain.setTargetAtTime(0.05 + ri * 0.16, now, tau);
      } else {
        // Natural Drops (A)
        this.rainNodes.bedFilterA.frequency.setTargetAtTime(1450 + ri * 1650, now, tau);
        this.rainNodes.bedFilterB.frequency.setTargetAtTime(520 + ri * 940, now, tau);
        this.rainNodes.bedGainB.gain.setTargetAtTime(0.08 + ri * 0.42, now, tau);
        this.rainNodes.hissFilter.frequency.setTargetAtTime(4800 - ri * 1550, now, tau);
        this.rainNodes.hissGain.gain.setTargetAtTime(0.04 + ri * 0.17, now, tau);
      }
    }

    // 3. Wind master level
    if (this.windNodes) {
      const wi = this.mix.wind;
      this.windNodes.outGain.gain.setTargetAtTime(toGain(wi.enabled, wi.level, 0.72), now, tau);
    }

    // 4. Gravel & foam per variant
    if (this.gravelNodes) {
      const g = this.mix.gravel;
      const gi = g.intensity / 100;
      const v = g.variant || 'a';
      this.gravelNodes.outGain.gain.setTargetAtTime(toGain(g.enabled, g.level, 0.68), now, tau);

      if (v === 'b') {
        // Wet Sand Fizz: crisp airy foam, minimal stone rattle
        this.gravelNodes.shingleFilter.frequency.setTargetAtTime(2400 - gi * 600, now, tau);
        this.gravelNodes.fizzFilter.frequency.setTargetAtTime(6600 - gi * 1400, now, tau);
      } else if (v === 'c') {
        // Cove Cobbles: deeper woody/stony frequencies
        this.gravelNodes.shingleFilter.frequency.setTargetAtTime(980 - gi * 440, now, tau);
        this.gravelNodes.fizzFilter.frequency.setTargetAtTime(4300 - gi * 1400, now, tau);
      } else {
        // Shingle Wash (A)
        this.gravelNodes.shingleFilter.frequency.setTargetAtTime(1750 - gi * 800, now, tau);
        this.gravelNodes.fizzFilter.frequency.setTargetAtTime(5900 - gi * 1650, now, tau);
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

    // 1. Restored Continuous Ocean Wave Engine (A: Original Surf, B: Warm Surf, C: Slow Rollers)
    const wavesCfg = this.mix.waves;
    const wi = wavesCfg.intensity / 100;
    const waveVar: LayerVariant = wavesCfg.variant || 'a';

    if (now >= this.nextWaveAt) {
      const periodScale = waveVar === 'c' ? 1.32 : 1.0;
      const minPeriod = (9.5 - wi * 5.0) * periodScale;
      const maxPeriod = (15.0 - wi * 6.8) * periodScale;
      const duration = minPeriod + Math.random() * (maxPeriod - minPeriod);
      const peakRatio = 0.28 + Math.random() * 0.14 - wi * 0.07;
      const amplitude = 0.55 + Math.random() * 0.45;
      const pan = (Math.random() - 0.5) * (waveVar === 'c' ? 0.65 : 0.28 + wi * 0.25);

      this.activeWaves.push({
        startTime: now,
        duration,
        peakRatio,
        amplitude,
        pan,
        plunged: false,
      });

      const overlap = 0.68 + Math.random() * 0.34 - wi * 0.14;
      this.nextWaveAt = now + duration * Math.max(0.45, overlap);
    }

    if (wi > 0.42 && waveVar !== 'c' && now >= this.nextSecondaryWaveAt) {
      const duration = 5.2 + Math.random() * 4.5;
      this.activeWaves.push({
        startTime: now,
        duration,
        peakRatio: 0.24 + Math.random() * 0.1,
        amplitude: 0.35 + wi * 0.4 * Math.random(),
        pan: (Math.random() - 0.5) * 0.62,
        plunged: false,
      });
      this.nextSecondaryWaveAt = now + (11 - wi * 5.5) + Math.random() * 7;
    }

    let totalCrest = 0;
    let totalBackwash = 0;
    let weightedPan = 0;
    let panWeight = 0;
    let primaryPhase = 0;

    this.activeWaves = this.activeWaves.filter((wave) => now < wave.startTime + wave.duration);
    for (let i = 0; i < this.activeWaves.length; i++) {
      const w = this.activeWaves[i];
      const u = Math.max(0, Math.min(1, (now - w.startTime) / w.duration));
      if (i === this.activeWaves.length - 1) primaryPhase = u;

      let env: number;
      if (u < w.peakRatio) {
        const rise = u / w.peakRatio;
        env = Math.pow(Math.sin(rise * Math.PI * 0.5), 1.65);
      } else {
        const fall = (u - w.peakRatio) / (1 - w.peakRatio);
        env = Math.pow(Math.cos(fall * Math.PI * 0.5), 1.45);
      }

      const amp = env * w.amplitude;
      totalCrest += amp;
      weightedPan += w.pan * amp;
      panWeight += amp;

      if (u > w.peakRatio * 0.78) {
        const bwU = (u - w.peakRatio * 0.78) / (1 - w.peakRatio * 0.78);
        totalBackwash += Math.sin(bwU * Math.PI) * Math.pow(1 - bwU, 0.55) * w.amplitude;
      }
    }

    const waveEnergy = Math.min(1.25, totalCrest);
    const backwashEnergy = Math.min(1.15, totalBackwash);
    const avgPan = panWeight > 0.01 ? weightedPan / panWeight : 0;

    this.telemetry.wavePhase = primaryPhase;
    this.telemetry.waveEnergy = Math.min(1, waveEnergy);
    this.telemetry.backwashEnergy = Math.min(1, backwashEnergy);

    if (this.wavesNodes && wavesCfg.enabled) {
      let swellGainTarget = 0.14 + waveEnergy * (0.42 + wi * 0.42);
      let swellFreqTarget = 125 + waveEnergy * (150 + wi * 240);
      let crestGainTarget = 0.04 + Math.pow(waveEnergy, 1.35) * (0.26 + wi * 0.48);
      let crestFreqTarget = 290 + waveEnergy * (480 + wi * 1100);
      let sprayGainTarget =
        Math.pow(Math.max(0, waveEnergy - 0.18), 1.8) * (0.04 + wi * 0.24) +
        backwashEnergy * (0.02 + wi * 0.08);

      if (waveVar === 'b') {
        // Flat-Foam Surf: deep water roll leads on waveEnergy; broadband foamy wash follows on backwashEnergy!
        swellGainTarget = 0.09 + waveEnergy * (0.48 + wi * 0.46);
        swellFreqTarget = 95 + waveEnergy * (110 + wi * 145);
        // Crest wash driven heavily by trailing backwash phase (phase lag breaks wind illusion)
        const washDrive = Math.min(1.15, waveEnergy * 0.35 + backwashEnergy * 0.85);
        crestGainTarget = 0.015 + Math.pow(washDrive, 1.45) * (0.28 + wi * 0.44);
        crestFreqTarget = 380 + washDrive * (1150 + wi * 1900);
        // Crisp fizzing foam peaks strictly during receding shoreline wash
        sprayGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.08), 1.35) * (0.07 + wi * 0.18);
      } else if (waveVar === 'c') {
        // Crisp Swash: deep quiet troughs between waves + sparkling high-frequency sandy foam swash
        swellGainTarget = 0.035 + Math.pow(waveEnergy, 1.35) * (0.46 + wi * 0.44);
        swellFreqTarget = 88 + waveEnergy * (95 + wi * 130);
        const washDrive = Math.min(1.15, waveEnergy * 0.25 + backwashEnergy * 0.95);
        crestGainTarget = 0.008 + Math.pow(washDrive, 1.65) * (0.24 + wi * 0.4);
        crestFreqTarget = 420 + washDrive * (1450 + wi * 2200);
        sprayGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.05), 1.2) * (0.11 + wi * 0.24);
      }

      this.wavesNodes.swellGain.gain.setTargetAtTime(swellGainTarget, now, 0.16);
      this.wavesNodes.swellFilter.frequency.setTargetAtTime(swellFreqTarget, now, 0.18);
      this.wavesNodes.crestGain.gain.setTargetAtTime(crestGainTarget, now, 0.14);
      this.wavesNodes.crestFilter.frequency.setTargetAtTime(crestFreqTarget, now, 0.18);
      this.wavesNodes.sprayGain.gain.setTargetAtTime(sprayGainTarget, now, 0.14);
      this.wavesNodes.panner.pan.setTargetAtTime(Math.max(-0.55, Math.min(0.55, avgPan)), now, 0.35);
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

    // 3. Rain (A: Natural Drops, B: Velvet Mist, C: Deck Patter)
    const rainCfg = this.mix.rain;
    const rainI = rainCfg.intensity / 100;
    const rainVar: LayerVariant = rainCfg.variant || 'a';
    if (this.rainNodes && rainCfg.enabled) {
      const squallMod =
        0.72 + 0.28 * (0.5 + 0.3 * Math.sin(t * 0.173) + 0.2 * Math.sin(t * 0.419 + 2.1));
      const gustCoupling = 1 + gustShaped * rainI * 0.32;
      const bedScale = rainVar === 'b' ? 0.78 : rainVar === 'c' ? 0.92 : 1.0;
      this.rainNodes.bedGainA.gain.setTargetAtTime(
        (0.24 + rainI * 0.46) * squallMod * gustCoupling * bedScale,
        now,
        0.25,
      );

      if (now >= this.nextRainDropAt) {
        this.spawnRaindropPlink(now, rainI, rainVar);
        const baseInterval = (rainVar === 'c' ? 0.17 : 0.26) - rainI * 0.14;
        this.nextRainDropAt = now + Math.max(0.04, baseInterval * (0.4 + Math.random() * 1.4));
      }
    }

    // 4. Wave-coupled Gravel & Foam (A: Shingle Wash, B: Wet Sand Fizz, C: Cove Cobbles)
    const gravelCfg = this.mix.gravel;
    const gravelI = gravelCfg.intensity / 100;
    const gravelVar: LayerVariant = gravelCfg.variant || 'a';
    if (this.gravelNodes && gravelCfg.enabled) {
      const drive = wavesCfg.enabled
        ? backwashEnergy
        : 0.4 + 0.4 * Math.sin(t * 0.58) * Math.sin(t * 0.23 + 0.7);
      const fizzMult = gravelVar === 'b' ? 1.55 : gravelVar === 'c' ? 0.5 : 1.0;
      const shingleMult = gravelVar === 'b' ? 0.32 : gravelVar === 'c' ? 1.35 : 1.0;

      const fizzTarget = (0.012 + drive * (0.14 + gravelI * 0.2)) * fizzMult;
      const shingleTarget = (0.01 + Math.pow(drive, 1.35) * (0.12 + gravelI * 0.34)) * shingleMult;

      this.gravelNodes.fizzGain.gain.setTargetAtTime(fizzTarget, now, 0.12);
      this.gravelNodes.shingleGain.gain.setTargetAtTime(shingleTarget, now, 0.12);

      if (drive > 0.2 && gravelVar !== 'b' && now >= this.nextGravelClusterAt) {
        this.spawnPebbleCluster(now, gravelI, drive, gravelVar);
        const gap = (0.34 - gravelI * 0.22) * (0.5 + Math.random() * 1.1);
        this.nextGravelClusterAt = now + Math.max(0.06, gap);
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

  private spawnRaindropPlink(time: number, intensity: number, variant: LayerVariant): void {
    if (!this.ctx || !this.rainNodes) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();

    const startFreq =
      variant === 'c'
        ? 680 + Math.random() * 1450 // Resonant stone/timber patter
        : variant === 'b'
          ? 2400 + Math.random() * 2600 // Tiny soft mist micro-drops
          : 1550 + Math.random() * 3200; // Natural coastal droplets

    osc.type = variant === 'c' ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(startFreq, time);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 0.52, time + 0.024);

    const ampScale = variant === 'b' ? 0.52 : variant === 'c' ? 1.35 : 1.0;
    const amp = (0.012 + Math.random() * 0.024) * (1.15 - intensity * 0.42) * ampScale;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(amp, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + (variant === 'c' ? 0.036 : 0.026));

    panner.pan.value = (Math.random() - 0.5) * 1.4;

    osc.connect(gain);
    gain.connect(panner);
    panner.connect(this.rainNodes.outGain);

    osc.start(time);
    osc.stop(time + 0.042);
  }

  private spawnPebbleCluster(
    time: number,
    intensity: number,
    drive: number,
    variant: LayerVariant,
  ): void {
    if (!this.ctx || !this.gravelNodes || !this.whiteBuffer) return;
    const ctx = this.ctx;
    const count = 2 + Math.floor(Math.random() * (3 + intensity * 4));

    for (let i = 0; i < count; i++) {
      const onset = time + Math.random() * 0.16;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      const pitchShift = variant === 'c' ? 0.54 : 1.0;
      filter.frequency.value =
        (720 + Math.random() * 2300) * (1.2 - intensity * 0.42) * pitchShift;
      filter.Q.value = variant === 'c' ? 4.8 + Math.random() * 3.5 : 3.5 + Math.random() * 4;

      const gain = ctx.createGain();
      const dur = (variant === 'c' ? 0.028 : 0.018) + Math.random() * 0.035;
      const peak = (0.04 + Math.random() * 0.09) * drive * (0.55 + intensity * 0.75);
      gain.gain.setValueAtTime(0.0001, onset);
      gain.gain.linearRampToValueAtTime(peak, onset + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, onset + dur);

      const pan = ctx.createStereoPanner();
      pan.pan.value = (Math.random() - 0.5) * 1.1;

      src.connect(filter);
      filter.connect(gain);
      gain.connect(pan);
      pan.connect(this.gravelNodes.outGain);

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
