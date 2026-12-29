import {AudioTelemetry, LayerMixMap, LayerVariant, SoundLayerId} from '../types/soundscape';
import {AudioBufferBank, buildAudioBuffers} from './buffers';
import {scheduleCoastalGullPhrase} from './gullChoreography';
import {
  SporadicTracker,
  WaveEventState,
  spawnFallbackGullCall,
  spawnFoghornEvent,
  spawnHarborBellFallback,
  spawnHarborLapSlap,
  spawnHullChopSlap,
  spawnPebbleCluster,
  spawnPlungingWaveCrash,
  spawnPuddleDrop,
  spawnRainSurfaceImpact,
  spawnSandpiperPeeps,
  spawnThunderEvent,
} from './sporadicSynths';
import {ActorsWorkletParamName, LiquidWorkletParamName} from './workletParams';
import liquidWorkletUrl from './worklets/liquid.worklet.ts?worker&url';
import coastalActorsWorkletUrl from './worklets/coastalActors.worklet.ts?worker&url';

/**
 * Real-time procedural coastal soundscape synthesizer built purely on Web Audio API.
 * Features dual off-thread typed AudioWorklets:
 *  - 'littoral-liquid-processor': Velvet Noise foam, Hansen sparse grit rain, van den Doel Minnaert bubbles
 *  - 'littoral-actors-processor': Selfridge/Farnell/Corcos wind, Conan ARMA + PhISM swash-locked shingle,
 *    float32-safe 24-resonator bronze bell buoy with 4-tapper roll ODE, and quad-voice Mindlin RK4 gull syrinx
 * Plus 4-stage Fineberg-Walters-Reiss 3D tortuous thunder, Hirschberg/Gilbert bore-steepened foghorns,
 * ISO 9613-1 distance staging, Dark Velvet Noise reverb, and scene-level spectral/refractory choreography.
 */
export class CoastalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private fadeGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private masterHpf: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private reverbNode: ConvolverNode | null = null;
  private reverbSendGain: GainNode | null = null;
  private liquidWorklet: AudioWorkletNode | null = null;
  private actorsWorklet: AudioWorkletNode | null = null;
  private buffers: AudioBufferBank | null = null;

  // Continuous layer nodes
  private wavesNodes: {
    outGain: GainNode;
    subDuckGain: GainNode;
    baseBedGain: GainNode;
    swellGain: GainNode;
    swellHp: BiquadFilterNode;
    swellFilter: BiquadFilterNode;
    crestGain: GainNode;
    crestHp: BiquadFilterNode;
    crestFilter: BiquadFilterNode;
    crestNotch: BiquadFilterNode;
    foamGain: GainNode;
    foamHp: BiquadFilterNode;
    foamShelf: BiquadFilterNode;
    sprayGain: GainNode;
    sprayFilter: BiquadFilterNode;
    bubbleGain: GainNode;
    panner: StereoPannerNode;
    revSend: GainNode;
  } | null = null;

  private rainNodes: {
    outGain: GainNode;
    subHp: BiquadFilterNode;
    presenceEq: BiquadFilterNode;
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
  private bellsOutGain: GainNode | null = null;

  private activeSources: AudioBufferSourceNode[] = [];
  private activeSporadicCleanups = new Map<AudioScheduledSourceNode, () => void>();
  private readonly sporadicTracker: SporadicTracker = {
    track: (source, onEnded) => {
      let cleaned = false;
      const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        this.activeSporadicCleanups.delete(source);
        source.onended = null;
        try {
          onEnded();
        } catch {
          // Ignore already disconnected nodes
        }
      };
      this.activeSporadicCleanups.set(source, cleanup);
      source.onended = cleanup;
    },
  };
  private tickIntervalId: number | null = null;

  private mix: LayerMixMap;
  private masterVolume = 0.78;
  private fadeMultiplier = 1.0;
  private duckMultiplier = 1.0;
  private isRunning = false;
  private isInitialized = false;
  private wantRunning = false;
  private generation = 0;
  private startPromise: Promise<boolean> | null = null;
  private lastTickAt = 0;
  private steppedParamCache = new Map<string, number>();

  // Stochastic event timers
  private nextWaveAt = 0;
  private nextSecondaryWaveAt = 0;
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
  private gullPresenceDuckUntil = 0;
  private attentionTokens = 5.0;
  private fogFadeDb = 0;
  private foghornGroupStep = 0;
  private visualGustOu = 0.25;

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
    this.lastWaveVariant = initialMix.waves.variant || 'a';
  }

  private handleDocumentVisibilityChange = (): void => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      this.isRunning &&
      this.wantRunning &&
      this.ctx &&
      this.ctx.state !== 'running'
    ) {
      this.ctx.resume().catch(() => undefined);
    }
  };

  private holdAudioParam(param: AudioParam, now: number, minValue?: number): void {
    const withHold = param as AudioParam & {cancelAndHoldAtTime?: (t: number) => AudioParam};
    if (typeof withHold.cancelAndHoldAtTime === 'function') {
      withHold.cancelAndHoldAtTime(now);
      if (minValue !== undefined && param.value < minValue) {
        param.setValueAtTime(minValue, now);
      }
      return;
    }
    param.cancelScheduledValues(now);
    const val = minValue !== undefined ? Math.max(minValue, param.value) : param.value;
    param.setValueAtTime(val, now);
  }

  private stopActiveSporadicNodes(): void {
    const entries = Array.from(this.activeSporadicCleanups.entries());
    this.activeSporadicCleanups.clear();
    for (const [source, cleanup] of entries) {
      try {
        source.stop();
      } catch {
        // Ignore already stopped sources
      }
      cleanup();
    }
  }

  public getIsRunning(): boolean {
    return this.isRunning;
  }

  public start(): Promise<boolean> {
    this.wantRunning = true;
    if (this.startPromise) {
      return this.startPromise;
    }
    const gen = this.generation;
    this.startPromise = this.performStart(gen).finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  private async performStart(gen: number): Promise<boolean> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      this.ctx = new AudioCtx({latencyHint: 'playback'});
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', this.handleDocumentVisibilityChange);
      }
    }

    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    if (!this.wantRunning || gen !== this.generation || !this.ctx) {
      if (this.ctx && this.ctx.state === 'running') {
        await this.ctx.suspend().catch(() => undefined);
      }
      return false;
    }

    if (!this.isInitialized) {
      await Promise.all([this.initLiquidWorklet(gen), this.initActorsWorklet(gen)]);
      if (!this.wantRunning || gen !== this.generation || !this.ctx) {
        if (this.ctx && this.ctx.state === 'running') {
          await this.ctx.suspend().catch(() => undefined);
        }
        return false;
      }
      this.buffers = buildAudioBuffers(this.ctx);
      this.buildGraph();
      this.isInitialized = true;
    }

    if (!this.wantRunning || gen !== this.generation || !this.ctx) {
      if (this.ctx && this.ctx.state === 'running') {
        await this.ctx.suspend().catch(() => undefined);
      }
      return false;
    }

    const now = this.ctx.currentTime;
    this.isRunning = true;
    this.lastTickAt = now;

    this.activeWaves = [];
    this.nextWaveAt = now + 0.1;
    this.nextSecondaryWaveAt = now + 4.2;
    this.nextThunderAt = now + 5.5 + Math.random() * 9;
    this.nextBirdAt = now + 3.0 + Math.random() * 5.5;
    this.nextGravelClusterAt = now + 0.5;
    this.nextFoghornAt = now + 6.5 + Math.random() * 8;
    this.nextBellAt = now + 2.5 + Math.random() * 4.5;
    this.foghornGroupStep = 0;
    this.attentionTokens = 5.0;
    this.gullPresenceDuckUntil = 0;
    this.fogFadeDb = 0;

    this.applyAllParameters(0.32);

    if (this.masterGain) {
      this.holdAudioParam(this.masterGain.gain, now, 0.0001);
      this.masterGain.gain.linearRampToValueAtTime(this.masterVolume, now + 1.1);
    }

    if (this.tickIntervalId === null) {
      this.tickIntervalId = window.setInterval(() => this.schedulerTick(), 50);
    }
    return true;
  }

  public async pause(): Promise<void> {
    this.wantRunning = false;
    if (this.startPromise) {
      await this.startPromise.catch(() => undefined);
    }
    if (!this.ctx || !this.isRunning) return;
    this.isRunning = false;
    this.lastTickAt = 0;
    this.telemetry.lightningFlash = 0;
    this.thunderDuckUntil = 0;
    this.foghornActiveUntil = 0;
    this.gullSilentUntil = 0;
    this.gullPresenceDuckUntil = 0;
    this.activeWaves = [];

    if (this.actorsWorklet) {
      try {
        this.actorsWorklet.port.postMessage({type: 'clearQueue'});
      } catch {
        // Ignore closed port
      }
    }

    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }

    const now = this.ctx.currentTime;
    if (this.masterGain) {
      this.holdAudioParam(this.masterGain.gain, now);
      this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.55);
    }

    await new Promise((resolve) => window.setTimeout(resolve, 600));
    if (!this.isRunning && !this.wantRunning) {
      // Stop any long-lived sporadic tails (thunder/foghorn/waves) while output is silent
      this.stopActiveSporadicNodes();
      if (this.ctx && this.ctx.state === 'running') {
        await this.ctx.suspend().catch(() => undefined);
      }
    }
  }

  public setMix(newMix: LayerMixMap, smoothSeconds = 0.22): void {
    const waveVarChanged = (newMix.waves.variant || 'a') !== this.lastWaveVariant;
    this.mix = newMix;
    this.lastWaveVariant = newMix.waves.variant || 'a';
    if (this.isInitialized && this.ctx) {
      if (waveVarChanged && this.isRunning) {
        this.nextWaveAt = Math.min(this.nextWaveAt, this.ctx.currentTime + 0.12);
        this.nextSecondaryWaveAt = Math.min(this.nextSecondaryWaveAt, this.ctx.currentTime + 0.45);
      }
      this.applyAllParameters(smoothSeconds);
    }
  }

  public setMasterVolume(volume01: number): void {
    this.masterVolume = Math.max(0, Math.min(1, volume01));
    if (this.ctx && this.masterGain && this.isRunning) {
      const now = this.ctx.currentTime;
      this.holdAudioParam(this.masterGain.gain, now);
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

  /** Ducks or restores output cleanly during transient OS audio focus loss (e.g., navigation voice). */
  public setAudioFocusDuck(multiplier01: number): void {
    this.duckMultiplier = Math.max(0.1, Math.min(1, multiplier01));
    if (this.ctx && this.duckGain) {
      const now = this.ctx.currentTime;
      this.duckGain.gain.setTargetAtTime(this.duckMultiplier, now, 0.08);
    }
  }

  /**
   * Immediately auditions sporadic layers so the user can compare A / B / C variants on demand.
   * Never blocked by automatic cross-source refractory timers.
   */
  public auditionLayer(id: SoundLayerId): void {
    if (!this.ctx || !this.isRunning || !this.buffers) return;
    const now = this.ctx.currentTime + 0.04;
    if (id === 'thunder') {
      this.triggerThunder(now);
    } else if (id === 'birds') {
      this.triggerCoastalBird(now, true);
    } else if (id === 'foghorn') {
      const fi = this.mix.foghorn.intensity / 100;
      const v = this.mix.foghorn.variant || 'a';
      this.triggerFoghorn(now, fi, v);
    } else if (id === 'bells') {
      const bi = this.mix.bells.intensity / 100;
      const v = this.mix.bells.variant || 'a';
      const vIdx = v === 'b' ? 1 : v === 'c' ? 2 : 0;
      if (this.actorsWorklet) {
        this.queueActorMessage(now + 0.04, {
          type: 'bellStrike',
          tapper: Math.floor(Math.random() * 4),
          velocity: 0.3 + bi * 0.14,
          variant: vIdx,
        });
        this.queueActorMessage(now + 0.62, {
          type: 'bellStrike',
          tapper: (1 + Math.floor(Math.random() * 3)) % 4,
          velocity: 0.2 + bi * 0.11,
          variant: vIdx,
        });
      } else if (this.bellsOutGain) {
        spawnHarborBellFallback(
          this.ctx,
          this.buffers,
          this.bellsOutGain,
          now + 0.04,
          bi,
          v,
          this.sporadicTracker,
        );
      }
    }
  }

  public dispose(): void {
    this.generation++;
    this.wantRunning = false;
    if (this.tickIntervalId !== null) {
      window.clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
    this.isRunning = false;
    this.lastTickAt = 0;
    this.telemetry.lightningFlash = 0;
    this.thunderDuckUntil = 0;
    this.foghornActiveUntil = 0;
    this.gullSilentUntil = 0;
    this.gullPresenceDuckUntil = 0;
    this.attentionTokens = 5.0;
    this.fogFadeDb = 0;
    this.activeWaves = [];
    this.steppedParamCache.clear();
    this.stopActiveSporadicNodes();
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
    if (this.actorsWorklet) {
      try {
        this.actorsWorklet.port.postMessage({type: 'clearQueue'});
        this.actorsWorklet.disconnect();
      } catch {
        // Ignore disconnected worklet
      }
      this.actorsWorklet = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.masterGain = null;
    this.fadeGain = null;
    this.duckGain = null;
    this.masterHpf = null;
    this.compressor = null;
    this.reverbNode = null;
    this.reverbSendGain = null;
    this.wavesNodes = null;
    this.rainNodes = null;
    this.puddlesNodes = null;
    this.windNodes = null;
    this.gravelNodes = null;
    this.thunderOutGain = null;
    this.birdsOutGain = null;
    this.foghornOutGain = null;
    this.bellsOutGain = null;
    this.buffers = null;
    this.isInitialized = false;
  }

  private async initLiquidWorklet(gen: number): Promise<void> {
    if (!this.ctx || !this.ctx.audioWorklet || this.liquidWorklet) return;
    try {
      await this.ctx.audioWorklet.addModule(liquidWorkletUrl);
      if (gen !== this.generation || !this.ctx) return;
      this.liquidWorklet = new AudioWorkletNode(this.ctx, 'littoral-liquid-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 6,
        outputChannelCount: [2, 2, 2, 2, 2, 2],
      });
    } catch {
      this.liquidWorklet = null;
    }
  }

  private async initActorsWorklet(gen: number): Promise<void> {
    if (!this.ctx || !this.ctx.audioWorklet || this.actorsWorklet) return;
    try {
      await this.ctx.audioWorklet.addModule(coastalActorsWorkletUrl);
      if (gen !== this.generation || !this.ctx) return;
      this.actorsWorklet = new AudioWorkletNode(this.ctx, 'littoral-actors-processor', {
        numberOfInputs: 0,
        numberOfOutputs: 4,
        outputChannelCount: [2, 2, 2, 2],
      });
    } catch {
      this.actorsWorklet = null;
    }
  }

  private setWorkletParam(
    name: LiquidWorkletParamName,
    value: number,
    now: number,
    tau = 0.16,
  ): void {
    if (!this.liquidWorklet) return;
    const param = this.liquidWorklet.parameters.get(name);
    if (param) {
      param.setTargetAtTime(value, now, tau);
    }
  }

  /** Deduplicates discrete AudioParam writes on the liquid worklet to avoid redundant event queue churn. */
  private setLiquidParamStepped(name: LiquidWorkletParamName, value: number, now: number): void {
    if (!this.liquidWorklet) return;
    const cacheKey = `L:${name}`;
    if (this.steppedParamCache.get(cacheKey) === value) return;
    const param = this.liquidWorklet.parameters.get(name);
    if (param) {
      param.setValueAtTime(value, now);
      this.steppedParamCache.set(cacheKey, value);
    }
  }

  private setActorsParam(
    name: ActorsWorkletParamName,
    value: number,
    now: number,
    tau = 0.16,
  ): void {
    if (!this.actorsWorklet) return;
    const param = this.actorsWorklet.parameters.get(name);
    if (param) {
      param.setTargetAtTime(value, now, tau);
    }
  }

  /** Sets discrete/stepped AudioWorklet params cleanly and deduplicates unchanged values. */
  private setActorsParamStepped(name: ActorsWorkletParamName, value: number, now: number): void {
    if (!this.actorsWorklet) return;
    const cacheKey = `A:${name}`;
    if (this.steppedParamCache.get(cacheKey) === value) return;
    const param = this.actorsWorklet.parameters.get(name);
    if (param) {
      param.setValueAtTime(value, now);
      this.steppedParamCache.set(cacheKey, value);
    }
  }

  private queueActorMessage(at: number, msg: Record<string, unknown>): void {
    if (!this.actorsWorklet) return;
    const delaySec = this.ctx ? Math.max(0, at - this.ctx.currentTime) : 0;
    this.actorsWorklet.port.postMessage({...msg, delaySec});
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
    const buffers = this.buffers!;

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

    this.duckGain = ctx.createGain();
    this.duckGain.gain.value = this.duckMultiplier;

    this.fadeGain = ctx.createGain();
    this.fadeGain.gain.value = this.fadeMultiplier;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0001;

    this.masterHpf.connect(this.compressor);
    this.compressor.connect(this.duckGain);
    this.duckGain.connect(this.fadeGain);
    this.fadeGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = buffers.reverbImpulse;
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
      this.actorsWorklet.connect(this.birdsOutGain, 3);
    }

    this.foghornOutGain = ctx.createGain();
    this.foghornOutGain.gain.value = 0;
    const fogDry = ctx.createGain();
    fogDry.gain.value = 0.56;
    const fogWet = ctx.createGain();
    fogWet.gain.value = 1.05;
    this.foghornOutGain.connect(fogDry);
    fogDry.connect(this.masterHpf);
    this.foghornOutGain.connect(fogWet);
    fogWet.connect(this.reverbNode);

    this.bellsOutGain = ctx.createGain();
    this.bellsOutGain.gain.value = 0;
    const bellsDry = ctx.createGain();
    bellsDry.gain.value = 0.52;
    const bellsWet = ctx.createGain();
    bellsWet.gain.value = 0.88;
    this.bellsOutGain.connect(bellsDry);
    bellsDry.connect(this.masterHpf);
    this.bellsOutGain.connect(bellsWet);
    bellsWet.connect(this.reverbNode);
    if (this.actorsWorklet) {
      const bellBus = ctx.createGain();
      bellBus.gain.value = 0.92;
      this.actorsWorklet.connect(bellBus, 2);
      bellBus.connect(this.bellsOutGain);
    }
  }

  private buildWavesLayer(): void {
    const ctx = this.ctx!;
    const buffers = this.buffers!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    const subDuckGain = ctx.createGain();
    subDuckGain.gain.value = 1.0;
    subDuckGain.connect(outGain);

    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    panner.connect(outGain);

    // Layer 1: Deep Ocean Floor Bed (steady low-level infragravity floor preventing silence drops)
    const bedSrc = this.createLoopingSource(buffers.brownB, 0.92);
    const bedFilter = ctx.createBiquadFilter();
    bedFilter.type = 'lowpass';
    bedFilter.frequency.value = 200;
    bedFilter.Q.value = 0.5;
    const baseBedGain = ctx.createGain();
    baseBedGain.gain.value = 0.08;
    bedSrc.connect(bedFilter);
    bedFilter.connect(baseBedGain);
    baseBedGain.connect(subDuckGain);

    // Layer 2: Far-Field Rolling Swells (uncorrelated pink noise, 300-800 Hz LPF per hydro-acoustic spec)
    const swellSrc = this.createLoopingSource(buffers.pinkB, 0.98);
    const swellHp = ctx.createBiquadFilter();
    swellHp.type = 'highpass';
    swellHp.frequency.value = 75;
    swellHp.Q.value = 0.55;
    const swellFilter = ctx.createBiquadFilter();
    swellFilter.type = 'lowpass';
    swellFilter.frequency.value = 420;
    swellFilter.Q.value = 0.55;
    const swellGain = ctx.createGain();
    swellGain.gain.value = 0.08;
    swellSrc.connect(swellHp);
    swellHp.connect(swellFilter);
    swellFilter.connect(swellGain);
    swellGain.connect(subDuckGain);

    // Layer 4: Turbulent Crest & Deane-Stokes Hinze-Scale Surf Wall (250 Hz - 2.5 kHz body)
    const crestSrc = this.createLoopingSource(buffers.pinkA, 1.0);
    const crestHp = ctx.createBiquadFilter();
    crestHp.type = 'highpass';
    crestHp.frequency.value = 195;
    crestHp.Q.value = 0.65;
    const crestFilter = ctx.createBiquadFilter();
    crestFilter.type = 'lowpass';
    crestFilter.frequency.value = 2400;
    crestFilter.Q.value = 0.52;
    const crestNotch = ctx.createBiquadFilter();
    crestNotch.type = 'peaking';
    crestNotch.frequency.value = 580;
    crestNotch.Q.value = 1.05;
    crestNotch.gain.value = -2.5;
    const crestGain = ctx.createGain();
    crestGain.gain.value = 0.03;
    crestSrc.connect(crestHp);
    crestHp.connect(crestFilter);
    crestFilter.connect(crestNotch);
    crestNotch.connect(crestGain);
    crestGain.connect(panner);

    // Layer 5: Phase-Lagged Swash & Smooth Velvet Foam Fizz
    const foamHp = ctx.createBiquadFilter();
    foamHp.type = 'highpass';
    foamHp.frequency.value = 3700;
    foamHp.Q.value = 0.55;
    const foamShelf = ctx.createBiquadFilter();
    foamShelf.type = 'highshelf';
    foamShelf.frequency.value = 6800;
    foamShelf.gain.value = 1.5;
    const foamLp = ctx.createBiquadFilter();
    foamLp.type = 'lowpass';
    foamLp.frequency.value = 11500;
    foamLp.Q.value = 0.5;
    const foamGain = ctx.createGain();
    foamGain.gain.value = 0.003;

    if (this.liquidWorklet) {
      this.liquidWorklet.connect(foamHp, 0);
    } else {
      const foamFallback = this.createLoopingSource(buffers.velvetFoam, 1.0);
      foamFallback.connect(foamHp);
    }
    foamHp.connect(foamShelf);
    foamShelf.connect(foamLp);
    foamLp.connect(foamGain);
    foamGain.connect(panner);

    // Classic spray path
    const spraySrc = this.createLoopingSource(buffers.white, 1.0);
    const sprayFilter = ctx.createBiquadFilter();
    sprayFilter.type = 'highpass';
    sprayFilter.frequency.value = 2400;
    const sprayGain = ctx.createGain();
    sprayGain.gain.value = 0.003;
    spraySrc.connect(sprayFilter);
    sprayFilter.connect(sprayGain);
    sprayGain.connect(panner);

    // Layer 6: Close-Shoreline van den Doel Minnaert Bubble Plume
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
      swellHp,
      swellFilter,
      crestGain,
      crestHp,
      crestFilter,
      crestNotch,
      foamGain,
      foamHp,
      foamShelf,
      sprayGain,
      sprayFilter,
      bubbleGain,
      panner,
      revSend: waveRevSend,
    };
  }

  private buildRainLayer(): void {
    const ctx = this.ctx!;
    const buffers = this.buffers!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    // Sub-bass high-pass clears <200 Hz (115 Hz on Wood Deck) so surf & thunder own the low end
    const subHp = ctx.createBiquadFilter();
    subHp.type = 'highpass';
    subHp.frequency.value = 200;
    subHp.Q.value = 0.707;

    // Subtle 2.4 kHz presence pocket ducked during close gull calls
    const presenceEq = ctx.createBiquadFilter();
    presenceEq.type = 'peaking';
    presenceEq.frequency.value = 2400;
    presenceEq.Q.value = 0.9;
    presenceEq.gain.value = 0;

    subHp.connect(presenceEq);
    presenceEq.connect(outGain);

    const sheetHp = ctx.createBiquadFilter();
    sheetHp.type = 'highpass';
    sheetHp.frequency.value = 2800;
    sheetHp.Q.value = 0.55;
    const sheetIsoLp = ctx.createBiquadFilter();
    sheetIsoLp.type = 'lowpass';
    sheetIsoLp.frequency.value = 6500;
    sheetIsoLp.Q.value = 0.5;
    const sheetGain = ctx.createGain();
    sheetGain.gain.value = 0.22;

    if (this.liquidWorklet) {
      this.liquidWorklet.connect(sheetHp, 3);
    } else {
      const sheetFallback = this.createLoopingSource(buffers.pinkB, 1.03);
      sheetFallback.connect(sheetHp);
    }
    sheetHp.connect(sheetIsoLp);
    sheetIsoLp.connect(sheetGain);
    sheetGain.connect(subHp);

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
    } else {
      const sparseFallback = this.createLoopingSource(buffers.sparseRain, 1.0);
      sparseFallback.connect(boilingHp);
    }
    boilingHp.connect(boilingLp);
    boilingLp.connect(boilingGain);
    boilingGain.connect(subHp);

    // Farnell Wood Modal Resonator Bank (Variant C: Wood Deck)
    const woodInput = ctx.createGain();
    woodInput.gain.value = 1.0;
    if (this.liquidWorklet) {
      this.liquidWorklet.connect(woodInput, 5);
    }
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
    woodOutGain.connect(subHp);

    outGain.connect(this.masterHpf!);
    const rainRevSend = ctx.createGain();
    rainRevSend.gain.value = 0.14;
    outGain.connect(rainRevSend);
    rainRevSend.connect(this.reverbNode!);

    this.rainNodes = {
      outGain,
      subHp,
      presenceEq,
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
    bubbleLp.frequency.value = 10500;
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
    const buffers = this.buffers!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    outGain.connect(this.masterHpf!);
    const windRevSend = ctx.createGain();
    windRevSend.gain.value = 0.22;
    outGain.connect(windRevSend);
    windRevSend.connect(this.reverbNode!);

    if (this.actorsWorklet) {
      this.actorsWorklet.connect(outGain, 0);
      this.windNodes = {outGain};
      return;
    }

    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    panner.connect(outGain);

    const lowSrc = this.createLoopingSource(buffers.brownB, 1.07);
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'bandpass';
    lowFilter.frequency.value = 110;
    lowFilter.Q.value = 0.75;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.06;
    lowSrc.connect(lowFilter);
    lowFilter.connect(lowGain);
    lowGain.connect(panner);

    const midSrc = this.createLoopingSource(buffers.pinkA, 0.94);
    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'bandpass';
    midFilter.frequency.value = 240;
    midFilter.Q.value = 0.9;
    const midGain = ctx.createGain();
    midGain.gain.value = 0.02;
    midSrc.connect(midFilter);
    midFilter.connect(midGain);
    midGain.connect(panner);

    const whistleSrc = this.createLoopingSource(buffers.pinkB, 1.13);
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
    const buffers = this.buffers!;
    const outGain = ctx.createGain();
    outGain.gain.value = 0;

    outGain.connect(this.masterHpf!);
    const gravelRevSend = ctx.createGain();
    gravelRevSend.gain.value = 0.1;
    outGain.connect(gravelRevSend);
    gravelRevSend.connect(this.reverbNode!);

    if (this.actorsWorklet) {
      this.actorsWorklet.connect(outGain, 1);
      this.gravelNodes = {outGain};
      return;
    }

    const shingleSrc = this.createLoopingSource(buffers.pinkB, 1.18);
    const shingleFilter = ctx.createBiquadFilter();
    shingleFilter.type = 'bandpass';
    shingleFilter.frequency.value = 1280;
    shingleFilter.Q.value = 1.35;
    const shingleGain = ctx.createGain();
    shingleGain.gain.value = 0.015;
    shingleSrc.connect(shingleFilter);
    shingleFilter.connect(shingleGain);
    shingleGain.connect(outGain);

    const rattleSrc = this.createLoopingSource(buffers.brownA, 1.09);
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

    // 1. Waves parameters across all 6 coastal variants (loudness-matched to ~-28 LUFS at 70%/50%)
    if (this.wavesNodes) {
      const w = this.mix.waves;
      const wi = w.intensity / 100;
      const v = w.variant || 'a';
      const waveVarTrim =
        v === 'c'
          ? 2.02 // Harbor Lapping (non-breaking gentle chop, piling slaps & bubbles)
          : v === 'd'
            ? 0.78 // Rocky Surge (heavier cliff slams & upward spray plumes)
            : v === 'e'
              ? 1.62 // Distant Swell (air-absorbed far-field horizon bed, zero crashes)
              : v === 'f'
                ? 1.5 // Open Sea / Hull Wash (steady offshore wake & waterline chop)
                : v === 'b'
                  ? 1.24 // Spilling Beach
                  : 1.0; // Plunging Surf
      this.wavesNodes.outGain.gain.setTargetAtTime(
        toGain(w.enabled, w.level, 0.94 * waveVarTrim),
        now,
        tau,
      );
      this.setLiquidParamStepped('foamEnabled', w.enabled && w.level > 0 ? 1 : 0, now);

      if (v === 'c') {
        // Harbor Lapping: warm close water slosh, prominent bubbles, intimate low reverb
        this.wavesNodes.swellHp.frequency.setTargetAtTime(95, now, tau);
        this.wavesNodes.crestHp.frequency.setTargetAtTime(185, now, tau);
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.65, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-1.8, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(2600, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(-3.0, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.32 + wi * 0.18, now, tau);
        this.wavesNodes.revSend.gain.setTargetAtTime(0.11, now, tau);
      } else if (v === 'd') {
        // Rocky Surge: steep cliff impact, crisp upward spray, turbulent cavern rebound
        this.wavesNodes.swellHp.frequency.setTargetAtTime(65, now, tau);
        this.wavesNodes.crestHp.frequency.setTargetAtTime(180, now, tau);
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.58, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-2.0, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(3200, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(1.8, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.16 + wi * 0.1, now, tau);
        this.wavesNodes.revSend.gain.setTargetAtTime(0.22, now, tau);
      } else if (v === 'e') {
        // Distant Swell: ISO air-absorbed far-field ocean breath, veiled highs, wide reverb
        this.wavesNodes.swellHp.frequency.setTargetAtTime(60, now, tau);
        this.wavesNodes.crestHp.frequency.setTargetAtTime(160, now, tau);
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.42, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-3.8, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(2400, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(-8.0, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.015, now, tau);
        this.wavesNodes.revSend.gain.setTargetAtTime(0.42, now, tau);
      } else if (v === 'f') {
        // Open Sea / Hull Wash: continuous silky hull wake, balanced waterline bubbles
        this.wavesNodes.swellHp.frequency.setTargetAtTime(70, now, tau);
        this.wavesNodes.crestHp.frequency.setTargetAtTime(185, now, tau);
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.5, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-2.2, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(2900, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(0.4, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.18 + wi * 0.1, now, tau);
        this.wavesNodes.revSend.gain.setTargetAtTime(0.12, now, tau);
      } else if (v === 'b') {
        // Spilling Beach: gentle sandy-slope breakers & lush lacy velvet foam
        this.wavesNodes.swellHp.frequency.setTargetAtTime(75, now, tau);
        this.wavesNodes.crestHp.frequency.setTargetAtTime(195, now, tau);
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.5, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-2.8, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(3600, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(1.5, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.11 + wi * 0.07, now, tau);
        this.wavesNodes.revSend.gain.setTargetAtTime(0.16, now, tau);
      } else {
        // Plunging Surf: classic 6-layer hydro-acoustic beach breakers
        this.wavesNodes.swellHp.frequency.setTargetAtTime(75, now, tau);
        this.wavesNodes.crestHp.frequency.setTargetAtTime(195, now, tau);
        this.wavesNodes.crestFilter.type = 'lowpass';
        this.wavesNodes.crestFilter.Q.setTargetAtTime(0.54, now, tau);
        this.wavesNodes.crestNotch.gain.setTargetAtTime(-2.5, now, tau);
        this.wavesNodes.foamHp.frequency.setTargetAtTime(3800, now, tau);
        this.wavesNodes.foamShelf.gain.setTargetAtTime(2.0, now, tau);
        this.wavesNodes.bubbleGain.gain.setTargetAtTime(0.13 + wi * 0.09, now, tau);
        this.wavesNodes.revSend.gain.setTargetAtTime(0.16, now, tau);
      }
    }

    // 2. Rain parameters per variant (A/B/C loudness-matched to ~-28 LUFS at 70%/50%)
    if (this.rainNodes) {
      const r = this.mix.rain;
      const ri = r.intensity / 100;
      const v = r.variant || 'a';
      const rVarIdx = v === 'b' ? 1 : v === 'c' ? 2 : 0;
      const rainVarTrim = v === 'c' ? 1.68 : v === 'b' ? 1.06 : 1.0;
      this.rainNodes.outGain.gain.setTargetAtTime(
        toGain(r.enabled, r.level, 1.9 * rainVarTrim),
        now,
        tau,
      );
      this.rainNodes.subHp.frequency.setTargetAtTime(v === 'c' ? 115 : 200, now, tau);
      this.setLiquidParamStepped('rainEnabled', r.enabled && r.level > 0 ? 1 : 0, now);
      this.setLiquidParamStepped('rainVariant', rVarIdx, now);

      if (v === 'b') {
        this.rainNodes.sheetHp.frequency.setTargetAtTime(2400 - ri * 1200, now, tau);
        this.rainNodes.sheetIsoLp.frequency.setTargetAtTime(6400 - ri * 900, now, tau);
        this.rainNodes.boilingHp.frequency.setTargetAtTime(1650 - ri * 450, now, tau);
        this.rainNodes.boilingLp.frequency.setTargetAtTime(7200, now, tau);
        this.rainNodes.woodOutGain.gain.setTargetAtTime(0.0001, now, tau);
      } else if (v === 'c') {
        this.rainNodes.sheetHp.frequency.setTargetAtTime(1350 - ri * 650, now, tau);
        this.rainNodes.sheetIsoLp.frequency.setTargetAtTime(3600 - ri * 800, now, tau);
        this.rainNodes.boilingHp.frequency.setTargetAtTime(820, now, tau);
        this.rainNodes.boilingLp.frequency.setTargetAtTime(4800, now, tau);
        this.rainNodes.woodOutGain.gain.setTargetAtTime(0.55 + Math.pow(ri, 0.8) * 1.35, now, tau);
      } else {
        this.rainNodes.sheetHp.frequency.setTargetAtTime(2500 - ri * 1650, now, tau);
        this.rainNodes.sheetIsoLp.frequency.setTargetAtTime(6400 - ri * 1500, now, tau);
        this.rainNodes.boilingHp.frequency.setTargetAtTime(1150 - ri * 320, now, tau);
        this.rainNodes.boilingLp.frequency.setTargetAtTime(8000 - ri * 1300, now, tau);
        this.rainNodes.woodOutGain.gain.setTargetAtTime(0.0001, now, tau);
      }
    }

    // 2b. Dedicated Rain Puddles parameters per variant (matched to ~-34 LUFS sparse detail bed)
    if (this.puddlesNodes) {
      const p = this.mix.puddles;
      const pi = p.intensity / 100;
      const v = p.variant || 'a';
      const pVarIdx = v === 'b' ? 1 : v === 'c' ? 2 : 0;
      const puddleVarTrim = v === 'a' ? 3.35 : v === 'c' ? 1.24 : 1.12;
      this.puddlesNodes.outGain.gain.setTargetAtTime(
        toGain(p.enabled, p.level, 2.55 * puddleVarTrim),
        now,
        tau,
      );
      this.setLiquidParamStepped('puddleVariant', pVarIdx, now);

      if (v === 'b') {
        this.puddlesNodes.bubbleHp.frequency.setTargetAtTime(240, now, tau);
        this.puddlesNodes.bubbleLp.frequency.setTargetAtTime(5200 - pi * 800, now, tau);
        this.puddlesNodes.bubbleGain.gain.setTargetAtTime(0.68 + pi * 0.28, now, tau);
      } else if (v === 'c') {
        this.puddlesNodes.bubbleHp.frequency.setTargetAtTime(320, now, tau);
        this.puddlesNodes.bubbleLp.frequency.setTargetAtTime(8600 - pi * 1200, now, tau);
        this.puddlesNodes.bubbleGain.gain.setTargetAtTime(0.36 + pi * 0.22, now, tau);
      } else {
        this.puddlesNodes.bubbleHp.frequency.setTargetAtTime(340, now, tau);
        this.puddlesNodes.bubbleLp.frequency.setTargetAtTime(11800 - pi * 3600, now, tau);
        this.puddlesNodes.bubbleGain.gain.setTargetAtTime(0.62 + pi * 0.28, now, tau);
      }
    }

    // 3. Wind master level + off-thread actors worklet params (A/B/C matched to ~-28.5 LUFS)
    const windVar = this.mix.wind.variant || 'a';
    const windVarIdx = windVar === 'b' ? 1 : windVar === 'c' ? 2 : 0;
    if (this.windNodes) {
      const wi = this.mix.wind;
      const windVarTrim = windVar === 'b' ? 0.74 : windVar === 'c' ? 1.34 : 1.0;
      this.windNodes.outGain.gain.setTargetAtTime(
        toGain(wi.enabled, wi.level, 1.36 * windVarTrim),
        now,
        tau,
      );
    }
    this.setActorsParamStepped(
      'windEnabled',
      this.mix.wind.enabled && this.mix.wind.level > 0 ? 1 : 0,
      now,
    );
    this.setActorsParam('windIntensity', this.mix.wind.intensity / 100, now, tau);
    this.setActorsParamStepped('windVariant', windVarIdx, now);

    // 4. Shoreline Gravel per variant (tamed & A/B/C matched to ~-28 LUFS integrated)
    const gravVar = this.mix.gravel.variant || 'a';
    const gravVarIdx = gravVar === 'b' ? 1 : gravVar === 'c' ? 2 : 0;
    if (this.gravelNodes) {
      const g = this.mix.gravel;
      const gi = g.intensity / 100;
      const v = g.variant || 'a';
      const gravVarTrim = v === 'b' ? 1.17 : v === 'c' ? 2.72 : 1.0;
      this.gravelNodes.outGain.gain.setTargetAtTime(
        toGain(g.enabled, g.level, 0.37 * gravVarTrim),
        now,
        tau,
      );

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
    this.setActorsParamStepped(
      'gravelEnabled',
      this.mix.gravel.enabled && this.mix.gravel.level > 0 ? 1 : 0,
      now,
    );
    this.setActorsParam('gravelIntensity', this.mix.gravel.intensity / 100, now, tau);
    this.setActorsParamStepped('gravelVariant', gravVarIdx, now);

    // 5. Thunder (A/B/C matched to ~-25 LUFS active strike core)
    if (this.thunderOutGain) {
      const th = this.mix.thunder;
      const thVarTrim = (th.variant || 'a') === 'c' ? 1.48 : (th.variant || 'a') === 'b' ? 0.98 : 1.0;
      this.thunderOutGain.gain.setTargetAtTime(
        toGain(th.enabled, th.level, 0.96 * thVarTrim),
        now,
        tau,
      );
    }

    // 6. Seagulls & Birds (boosted & A/B/C matched to ~-30.5 LUFS active call)
    if (this.birdsOutGain) {
      const b = this.mix.birds;
      const bVar = b.variant || 'a';
      const birdVarTrim = bVar === 'c' ? 1.63 : bVar === 'b' ? 1.13 : 1.0;
      this.birdsOutGain.gain.setTargetAtTime(
        toGain(b.enabled, b.level, 1.26 * birdVarTrim),
        now,
        tau,
      );
    }
    this.setActorsParamStepped(
      'birdsEnabled',
      this.mix.birds.enabled && this.mix.birds.level > 0 ? 1 : 0,
      now,
    );

    // 7. Pneumatic Foghorn (A/B/C matched to ~-27 LUFS active blast)
    if (this.foghornOutGain) {
      const f = this.mix.foghorn;
      const fVar = f.variant || 'a';
      const fogVarTrim = fVar === 'c' ? 1.82 : fVar === 'b' ? 1.11 : 1.0;
      this.foghornOutGain.gain.setTargetAtTime(
        toGain(f.enabled, f.level, 0.95 * fogVarTrim),
        now,
        tau,
      );
    }

    // 8. Cast-Bronze Harbor Bells (independent layer, A/B/C matched to ~-27.5 LUFS active toll)
    const bellVar = this.mix.bells.variant || 'a';
    const bellVarIdx = bellVar === 'b' ? 1 : bellVar === 'c' ? 2 : 0;
    if (this.bellsOutGain) {
      const bl = this.mix.bells;
      const bellVarTrim = bellVar === 'b' ? 0.93 : bellVar === 'c' ? 1.11 : 1.0;
      this.bellsOutGain.gain.setTargetAtTime(
        toGain(bl.enabled, bl.level, 0.225 * bellVarTrim),
        now,
        tau,
      );
    }
    this.setActorsParamStepped(
      'bellEnabled',
      this.mix.bells.enabled && this.mix.bells.level > 0 ? 1 : 0,
      now,
    );
    this.setActorsParam('bellIntensity', this.mix.bells.intensity / 100, now, tau);
    this.setActorsParamStepped('bellVariant', bellVarIdx, now);
  }

  private schedulerTick(): void {
    if (!this.ctx || !this.isRunning || !this.buffers) return;
    const now = this.ctx.currentTime;
    const rawDt = this.lastTickAt > 0 ? now - this.lastTickAt : 0.05;
    const tickDt = Math.max(0.01, Math.min(1.0, rawDt));
    this.lastTickAt = now;
    const t = now + this.simTimeOffset;

    if (this.telemetry.lightningFlash > 0.002) {
      this.telemetry.lightningFlash *= Math.exp(-tickDt * 3.0);
    } else {
      this.telemetry.lightningFlash = 0;
    }

    // Global Foreground Attention Token Bucket (arousal budget preventing simultaneous foreground pile-ups)
    let fgEnabledCount = 0;
    let fgIntensitySum = 0;
    if (this.mix.thunder.enabled && this.mix.thunder.level > 0) {
      fgEnabledCount++;
      fgIntensitySum += this.mix.thunder.intensity / 100;
    }
    if (this.mix.birds.enabled && this.mix.birds.level > 0) {
      fgEnabledCount++;
      fgIntensitySum += this.mix.birds.intensity / 100;
    }
    if (this.mix.foghorn.enabled && this.mix.foghorn.level > 0) {
      fgEnabledCount++;
      fgIntensitySum += this.mix.foghorn.intensity / 100;
    }
    const avgFgIntensity = fgEnabledCount > 0 ? fgIntensitySum / fgEnabledCount : 0.4;
    this.attentionTokens = Math.min(
      6.0,
      this.attentionTokens + tickDt * (0.075 + 0.095 * avgFgIntensity),
    );

    // Slow 30-90 s atmospheric propagation OU drift for over-water foghorn fading (+/-4 to 5 dB)
    this.fogFadeDb +=
      (-this.fogFadeDb / 55) * tickDt +
      0.55 * Math.sqrt(tickDt) * (Math.random() + Math.random() - 1.0);
    this.fogFadeDb = Math.max(-5.5, Math.min(4.5, this.fogFadeDb));

    // Subtle -2.2 dB presence pocket (2.4 kHz rain EQ + wind foliage duck) during close gull calls
    const gullDuckActive = now < this.gullPresenceDuckUntil;
    this.setActorsParam(
      'gullPresenceDuck',
      gullDuckActive ? 0.78 : 1.0,
      now,
      gullDuckActive ? 0.06 : 0.28,
    );
    if (this.rainNodes) {
      this.rainNodes.presenceEq.gain.setTargetAtTime(
        gullDuckActive ? -2.2 : 0,
        now,
        gullDuckActive ? 0.06 : 0.28,
      );
    }

    // 1. 6-Layer Physically Grounded Hydro-Acoustic Ocean Wave Engine
    const wavesCfg = this.mix.waves;
    const wavesActive = wavesCfg.enabled && wavesCfg.level > 0;
    const wi = wavesCfg.intensity / 100;
    const waveVar: LayerVariant = wavesCfg.variant || 'a';

    let waveEnergy = 0;
    let backwashEnergy = 0;

    if (wavesActive) {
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
        let minPeriod: number;
        let maxPeriod: number;
        let peakRatio: number;
        let panStart: number;
        let panEnd: number;
        let overlap: number;

        if (waveVar === 'c') {
          // Harbor Lapping: short, irregular sheltered chop
          minPeriod = 2.0 - wi * 0.75;
          maxPeriod = 4.1 - wi * 1.4;
          peakRatio = 0.28 + Math.random() * 0.14;
          panStart = (Math.random() - 0.5) * 1.3;
          panEnd = Math.max(-0.72, Math.min(0.72, panStart + (Math.random() - 0.5) * 0.35));
          overlap = 0.45 + Math.random() * 0.28 - wi * 0.1;
        } else if (waveVar === 'd') {
          // Rocky Surge: steep cliff buildup & rapid surge
          minPeriod = 8.2 - wi * 3.8;
          maxPeriod = 12.6 - wi * 5.0;
          peakRatio = 0.22 + Math.random() * 0.07 - wi * 0.03;
          const peelDir = Math.random() < 0.5 ? 1 : -1;
          panStart = peelDir * (0.15 + Math.random() * 0.42);
          panEnd = panStart * 0.55 + (Math.random() - 0.5) * 0.25;
          const setGap = waveGroupEnv < 0.48 ? 1.02 : 0.76;
          overlap = setGap + Math.random() * 0.26 - wi * 0.15;
        } else if (waveVar === 'e') {
          // Distant Swell: very slow far-field horizon breath, wide diffuse stereo center
          minPeriod = 13.5 - wi * 4.5;
          maxPeriod = 20.5 - wi * 6.5;
          peakRatio = 0.42 + Math.random() * 0.09;
          panStart = (Math.random() - 0.5) * 0.26;
          panEnd = (Math.random() - 0.5) * 0.26;
          overlap = 0.62 + Math.random() * 0.18;
        } else if (waveVar === 'f') {
          // Open Sea / Hull Wash: steady offshore rolling swell passing port <-> starboard
          minPeriod = 6.2 - wi * 2.1;
          maxPeriod = 9.8 - wi * 3.1;
          peakRatio = 0.44 + Math.random() * 0.1;
          const side = Math.random() < 0.5 ? 1 : -1;
          panStart = side * (0.18 + Math.random() * 0.24);
          panEnd = -side * (0.14 + Math.random() * 0.22);
          overlap = 0.56 + Math.random() * 0.2 - wi * 0.08;
        } else {
          // Plunging Surf ('a') & Spilling Beach ('b')
          const periodScale = waveVar === 'b' ? 1.15 : 1.0;
          minPeriod = (9.2 - wi * 4.5) * periodScale;
          maxPeriod = (14.4 - wi * 6.0) * periodScale;
          peakRatio = 0.31 + Math.random() * 0.1 - wi * 0.05;
          const peelDir = Math.random() < 0.5 ? 1 : -1;
          const peelSpan = 0.32 + wi * 0.36;
          panStart = peelDir * (-peelSpan * (0.45 + Math.random() * 0.45));
          panEnd = peelDir * (peelSpan * (0.45 + Math.random() * 0.45));
          const setGap = waveGroupEnv < 0.48 ? 1.08 : 0.78;
          overlap = setGap + Math.random() * 0.28 - wi * 0.16;
        }

        const duration = minPeriod + Math.random() * Math.max(0.4, maxPeriod - minPeriod);
        const setBoost = 0.62 + waveGroupEnv * 0.52;
        const amplitude = Math.min(1.18, (0.45 + Math.random() * 0.55) * setBoost);

        this.activeWaves.push({
          startTime: now,
          duration,
          peakRatio,
          amplitude,
          panStart,
          panEnd,
          plunged: false,
        });

        this.nextWaveAt = now + duration * Math.max(0.38, overlap);
      }

      const allowSecondary =
        waveVar === 'c'
          ? true
          : waveVar === 'f'
            ? wi > 0.22
            : waveVar !== 'e' && wi > 0.48;
      if (allowSecondary && now >= this.nextSecondaryWaveAt) {
        const isChop = waveVar === 'c';
        const isHull = waveVar === 'f';
        const duration = isChop
          ? 1.5 + Math.random() * 1.8
          : isHull
            ? 3.4 + Math.random() * 2.6
            : 5.8 + Math.random() * 4.2;
        const panStart = (Math.random() - 0.5) * (isChop ? 1.35 : 0.85);
        this.activeWaves.push({
          startTime: now,
          duration,
          peakRatio: isChop ? 0.3 : 0.34 + Math.random() * 0.08,
          amplitude: (isChop ? 0.35 : 0.38) + wi * 0.4 * Math.random(),
          panStart,
          panEnd: Math.max(-0.7, Math.min(0.7, panStart + (Math.random() - 0.5) * 0.48)),
          plunged: false,
        });
        this.nextSecondaryWaveAt =
          now +
          (isChop
            ? 1.1 + Math.random() * (2.2 - wi * 1.1)
            : isHull
              ? 3.2 - wi * 1.4 + Math.random() * 3.0
              : 12 - wi * 5.8 + Math.random() * 7.5);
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

        let swellEnv: number;
        if (u < w.peakRatio) {
          const rise = u / w.peakRatio;
          swellEnv = Math.pow(Math.sin(rise * Math.PI * 0.5), waveVar === 'd' ? 2.1 : 1.85);
        } else {
          const fall = (u - w.peakRatio) / (1 - w.peakRatio);
          swellEnv = Math.pow(Math.cos(fall * Math.PI * 0.5), waveVar === 'd' ? 1.65 : 1.35);
        }

        const amp = swellEnv * w.amplitude;
        totalSwell += amp;

        const peelProgress = Math.max(0, Math.min(1, (u - w.peakRatio * 0.55) / 0.48));
        const curPan = w.panStart + (w.panEnd - w.panStart) * peelProgress;
        weightedPan += curPan * amp;
        panWeight += amp;

        // Variant-specific wave crest transient impacts
        if (!w.plunged && this.wavesNodes && u >= w.peakRatio * 0.8) {
          if (waveVar === 'c') {
            if (w.amplitude * (0.55 + wi * 0.55) > 0.34) {
              w.plunged = true;
              spawnHarborLapSlap(
                this.ctx,
                this.buffers,
                this.wavesNodes.outGain,
                now,
                w,
                wi,
                this.sporadicTracker,
              );
            }
          } else if (waveVar === 'f') {
            if (w.amplitude * (0.48 + wi * 0.62) > 0.36) {
              w.plunged = true;
              spawnHullChopSlap(
                this.ctx,
                this.buffers,
                this.wavesNodes.outGain,
                now,
                w,
                wi,
                this.sporadicTracker,
              );
            }
          } else if (waveVar !== 'e') {
            const impactThresh = waveVar === 'b' ? 0.52 : waveVar === 'd' ? 0.3 : 0.36;
            // Convex drive keeps plunging air-tube booms silent at 0%, restrained at low, and full at storm
            const crashDrive = Math.pow(wi, 1.15) * 1.82;
            if (w.amplitude * crashDrive > impactThresh) {
              w.plunged = true;
              spawnPlungingWaveCrash(
                this.ctx,
                this.buffers,
                this.wavesNodes.subDuckGain,
                now,
                w,
                wi,
                waveVar,
                this.sporadicTracker,
              );
            }
          }
        }

        if (u >= w.peakRatio * 0.65) {
          const breakU = (u - w.peakRatio * 0.65) / (1 - w.peakRatio * 0.65);
          const wallEnv =
            breakU < 0.16
              ? Math.sin((breakU / 0.16) * Math.PI * 0.5)
              : Math.pow(Math.cos(((breakU - 0.16) / 0.84) * Math.PI * 0.5), 1.5);
          totalCrestWall += wallEnv * w.amplitude;
        }

        const lagStart = Math.min(0.75, w.peakRatio + 1.15 / Math.max(4.5, w.duration));
        if (u > lagStart) {
          const bwU = (u - lagStart) / (1 - lagStart);
          const swashEnv = Math.sin(bwU * Math.PI) * Math.pow(1 - bwU, 0.42);
          totalBackwash += swashEnv * w.amplitude;
        }
      }

      waveEnergy = Math.min(1.22, totalSwell);
      const crestWallEnergy = Math.min(1.18, totalCrestWall);
      backwashEnergy = Math.min(1.15, totalBackwash);
      const avgPan = panWeight > 0.01 ? weightedPan / panWeight : 0;

      this.telemetry.wavePhase = primaryPhase;
      this.telemetry.waveEnergy = Math.min(1, waveEnergy);
      this.telemetry.backwashEnergy = Math.min(1, backwashEnergy);

      if (this.wavesNodes) {
        // Convex intensity curve (wi^1.45, normalized to 1.0x at wi=0.50) keeps sub-bass gentle at
        // calm-to-moderate settings and lets heavy ocean weight bloom naturally into storm surf.
        const wiConv = Math.pow(wi, 1.45);
        const bedScale = 0.08 + 2.51 * wiConv;
        const swellFloorScale = 0.22 + 2.13 * wiConv;
        const swellDynScale = 0.26 + 2.02 * wiConv;

        const bedAt50 =
          waveVar === 'e'
            ? 0.095
            : waveVar === 'f'
              ? 0.088
              : waveVar === 'c'
                ? 0.042
                : waveVar === 'd'
                  ? 0.132
                  : waveVar === 'b'
                    ? 0.092
                    : 0.105;
        const bedFloor = bedAt50 * bedScale;
        this.wavesNodes.baseBedGain.gain.setTargetAtTime(bedFloor * infragravity, now, 0.35);

        let swellGainTarget =
          0.095 * swellFloorScale + Math.pow(waveEnergy, 1.2) * (0.62 * swellDynScale);
        let swellFreqTarget = 220 + waveEnergy * (200 + wi * 320);
        let crestGainTarget = 0.022 + Math.pow(crestWallEnergy, 1.35) * (0.52 + wi * 0.88);
        let crestFreqTarget = 1750 + crestWallEnergy * (950 + wi * 1250);
        let foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.04), 1.15) * (0.048 + wi * 0.065);
        let sprayGainTarget = Math.pow(Math.max(0, crestWallEnergy - 0.3), 1.6) * (0.014 + wi * 0.055);
        let waveBubRate = 5 + Math.min(1, crestWallEnergy * 0.65 + backwashEnergy * 0.55) * (14 + wi * 36);
        let waveBubGain = 0.12 + Math.min(1, crestWallEnergy * 0.65 + backwashEnergy * 0.55) * (0.28 + wi * 0.3);

        if (waveVar === 'b') {
          // Spilling Beach: softer pink swell & lush extended velvet foam swash
          swellGainTarget =
            0.095 * swellFloorScale + Math.pow(waveEnergy, 1.15) * (0.56 * swellDynScale);
          swellFreqTarget = 210 + waveEnergy * (175 + wi * 270);
          crestGainTarget = 0.026 + Math.pow(crestWallEnergy, 1.25) * (0.47 + wi * 0.78);
          crestFreqTarget = 1550 + crestWallEnergy * (850 + wi * 1150);
          foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.03), 1.1) * (0.058 + wi * 0.072);
        } else if (waveVar === 'c') {
          // Harbor Lapping: gentle low water movement, soft slosh (no sub-bass boom), lively bubbles
          swellGainTarget =
            0.075 * swellFloorScale + Math.pow(waveEnergy, 1.05) * (0.42 * swellDynScale);
          swellFreqTarget = 180 + waveEnergy * (140 + wi * 180);
          crestGainTarget = 0.024 + Math.pow(crestWallEnergy, 1.15) * (0.26 + wi * 0.4);
          crestFreqTarget = 520 + crestWallEnergy * (440 + wi * 420);
          foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.04), 1.2) * (0.012 + wi * 0.02);
          sprayGainTarget = 0.0001;
          const lapDrive = Math.min(1, waveEnergy * 0.7 + crestWallEnergy * 0.5);
          waveBubRate = 12 + lapDrive * (24 + wi * 42);
          waveBubGain = 0.24 + lapDrive * (0.34 + wi * 0.26);
        } else if (waveVar === 'd') {
          // Rocky Surge: muscular cliff surge wall, crisp upward spray, shorter foam tail
          swellGainTarget =
            0.115 * swellFloorScale + Math.pow(waveEnergy, 1.25) * (0.72 * swellDynScale);
          swellFreqTarget = 220 + waveEnergy * (210 + wi * 340);
          crestGainTarget = 0.026 + Math.pow(crestWallEnergy, 1.4) * (0.62 + wi * 1.02);
          crestFreqTarget = 1300 + crestWallEnergy * (1050 + wi * 1350);
          foamGainTarget = Math.pow(Math.max(0, backwashEnergy - 0.08), 1.35) * (0.032 + wi * 0.045);
          sprayGainTarget = Math.pow(Math.max(0, crestWallEnergy - 0.18), 1.35) * (0.042 + wi * 0.115);
          const surgeDrive = Math.min(1, crestWallEnergy * 0.85 + backwashEnergy * 0.4);
          waveBubRate = 7 + surgeDrive * (18 + wi * 40);
          waveBubGain = 0.16 + surgeDrive * (0.32 + wi * 0.3);
        } else if (waveVar === 'e') {
          // Distant Swell: veiled far-field horizon rollers, air-absorbed <1.1 kHz, zero close hiss/bubbles
          const slowBreath = 0.72 + 0.28 * Math.sin((t * 2 * Math.PI) / 16.5);
          swellGainTarget =
            (0.145 * swellFloorScale + Math.pow(waveEnergy, 1.05) * (0.58 * swellDynScale)) *
            slowBreath;
          swellFreqTarget = 175 + waveEnergy * (145 + wi * 180);
          crestGainTarget =
            (0.072 +
              Math.pow(waveEnergy * 0.6 + crestWallEnergy * 0.4, 1.15) * (0.36 + wi * 0.52)) *
            slowBreath;
          crestFreqTarget = 420 + waveEnergy * (380 + wi * 480);
          foamGainTarget = 0.0001;
          sprayGainTarget = 0.0001;
          waveBubRate = 0;
          waveBubGain = 0;
        } else if (waveVar === 'f') {
          // Open Sea / Hull Wash: steady offshore wake hiss + rhythmic port/starboard rolling swell
          const hullRoll = 0.8 + 0.2 * Math.sin((t * 2 * Math.PI) / (7.8 - wi * 2.2));
          swellGainTarget =
            (0.115 * swellFloorScale + Math.pow(waveEnergy, 1.05) * (0.48 * swellDynScale)) *
            hullRoll;
          swellFreqTarget = 195 + waveEnergy * (165 + wi * 220);
          // Continuous hull-passing wake floor so it feels like moving/drifting through open water
          crestGainTarget =
            (0.155 + wi * 0.18 + Math.pow(crestWallEnergy, 1.1) * (0.26 + wi * 0.38)) * hullRoll;
          crestFreqTarget = 740 + (0.35 + crestWallEnergy * 0.65) * (580 + wi * 780);
          foamGainTarget =
            (0.016 + Math.pow(Math.max(0, waveEnergy - 0.12), 1.05) * (0.022 + wi * 0.032)) *
            hullRoll;
          sprayGainTarget = Math.pow(Math.max(0, crestWallEnergy - 0.35), 1.5) * (0.012 + wi * 0.035);
          const wakeDrive = Math.min(1, 0.3 + waveEnergy * 0.45 + crestWallEnergy * 0.35);
          waveBubRate = 8 + wakeDrive * (14 + wi * 26);
          waveBubGain = 0.16 + wakeDrive * (0.22 + wi * 0.22);
        }

        this.wavesNodes.swellGain.gain.setTargetAtTime(swellGainTarget, now, 0.16);
        this.wavesNodes.swellFilter.frequency.setTargetAtTime(swellFreqTarget, now, 0.2);
        this.wavesNodes.crestGain.gain.setTargetAtTime(crestGainTarget, now, 0.12);
        this.wavesNodes.crestFilter.frequency.setTargetAtTime(crestFreqTarget, now, 0.18);
        this.wavesNodes.foamGain.gain.setTargetAtTime(foamGainTarget, now, 0.14);
        this.wavesNodes.sprayGain.gain.setTargetAtTime(sprayGainTarget, now, 0.14);
        this.wavesNodes.panner.pan.setTargetAtTime(Math.max(-0.68, Math.min(0.68, avgPan)), now, 0.22);

        const foamPps =
          waveVar === 'f'
            ? 480 + waveEnergy * 240 + wi * 200
            : 380 + backwashEnergy * 340 + wi * 220;
        this.setLiquidParamStepped('foamEnabled', waveVar === 'e' ? 0 : 1, now);
        this.setWorkletParam('foamDensity', foamPps, now, 0.2);
        this.setWorkletParam('waveBubbleRate', waveBubRate, now, 0.16);
        this.setWorkletParam('waveBubbleGain', waveBubGain, now, 0.16);

        const subDuckTarget = now < this.thunderDuckUntil ? 0.61 : 1.0;
        const subDuckTau = now < this.thunderDuckUntil ? 0.025 : 0.52;
        this.wavesNodes.subDuckGain.gain.setTargetAtTime(subDuckTarget, now, subDuckTau);
      }
    } else {
      if (this.activeWaves.length > 0) this.activeWaves = [];
      this.telemetry.wavePhase = 0;
      this.telemetry.waveEnergy = 0;
      this.telemetry.backwashEnergy = 0;
      this.setLiquidParamStepped('foamEnabled', 0, now);
      this.setWorkletParam('waveBubbleRate', 0, now, 0.12);
      this.setWorkletParam('waveBubbleGain', 0, now, 0.12);
    }

    // 2. Coastal Wind
    const windCfg = this.mix.wind;
    const windI = windCfg.intensity / 100;
    const windCurve = Math.pow(windI, 1.35);
    const windVar: LayerVariant = windCfg.variant || 'a';
    const windVarIdx = windVar === 'b' ? 1 : windVar === 'c' ? 2 : 0;

    const dtScale = tickDt / 0.05;
    const ouTarget = 0.25 + windI * 0.55;
    const ouNoise = (Math.random() + Math.random() - 1.0) * (0.045 + windI * 0.09);
    this.visualGustOu +=
      Math.min(0.6, 0.045 * dtScale) * (ouTarget - this.visualGustOu) +
      ouNoise * Math.sqrt(dtScale);
    this.visualGustOu = Math.max(0.02, Math.min(1.0, this.visualGustOu));
    const gustShaped = this.visualGustOu;
    this.telemetry.gustEnergy = gustShaped * (0.12 + windI * 0.88);

    const windDuckTarget = now < this.foghornActiveUntil ? 0.74 : 1.0;
    this.setActorsParamStepped('windEnabled', windCfg.enabled && windCfg.level > 0 ? 1 : 0, now);
    this.setActorsParam('windIntensity', windI, now, 0.18);
    this.setActorsParamStepped('windVariant', windVarIdx, now);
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
      const whistleFreq = 500 + windI * 460 + gustShaped * (140 + windI * 310);
      const lowQ = 0.7 + windI * 0.85;
      const midQ = 0.85 + windI * 1.55;

      let lowG =
        (0.008 + windCurve * 0.31 + gustShaped * (0.01 + Math.pow(windI, 1.15) * 0.78)) *
        windDuckTarget;
      let midG =
        (0.003 + windCurve * 0.13 + gustShaped * (0.005 + Math.pow(windI, 1.2) * 0.56)) *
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

    // 3. Coastal Rain
    const rainCfg = this.mix.rain;
    const rainI = rainCfg.intensity / 100;
    const rainVar: LayerVariant = rainCfg.variant || 'a';
    const rainVarIdx = rainVar === 'b' ? 1 : rainVar === 'c' ? 2 : 0;
    const windSuppress = windCfg.enabled ? (windCfg.level / 100) * windI : 0;

    if (this.rainNodes && rainCfg.enabled && rainCfg.level > 0) {
      const squallMod =
        0.84 + 0.16 * (0.5 + 0.3 * Math.sin(t * 0.173) + 0.2 * Math.sin(t * 0.419 + 2.1));
      const gustCoupling = 1 + this.telemetry.gustEnergy * rainI * 0.24;

      const sheetScale = rainVar === 'c' ? 0.7 : rainVar === 'b' ? 0.92 : 1.0;
      const sheetLevel =
        (0.07 + Math.pow(rainI, 0.85) * 0.67) * squallMod * gustCoupling * sheetScale;
      this.rainNodes.sheetGain.gain.setTargetAtTime(sheetLevel, now, 0.22);

      const boilScale = rainVar === 'b' ? 1.12 : rainVar === 'c' ? 0.65 : 1.0;
      const boilLevel = (0.06 + Math.pow(rainI, 0.85) * 0.61) * squallMod * boilScale;
      this.rainNodes.boilingGain.gain.setTargetAtTime(boilLevel, now, 0.18);

      const targetRate =
        rainVar === 'b' ? 3 + rainI * 22 : rainVar === 'c' ? 4 + rainI * 29 : 2.5 + rainI * 20;

      this.setLiquidParamStepped('rainEnabled', 1, now);
      this.setLiquidParamStepped('rainVariant', rainVarIdx, now);
      this.setWorkletParam('rainSparseRate', 130 + Math.pow(rainI, 1.15) * 640, now, 0.18);
      this.setWorkletParam('rainGrit', 0.52 + rainI * 0.12, now, 0.2);
      this.setWorkletParam('rainDropRate', targetRate, now, 0.16);
      this.setWorkletParam('rainDropIntensity', rainI, now, 0.18);

      // Main-thread fallback only when AudioWorklet is unavailable
      if (!this.liquidWorklet) {
        const expectedInTick = targetRate * tickDt;
        const wholeDrops = Math.floor(expectedInTick);
        const fracDrop = Math.random() < expectedInTick - wholeDrops ? 1 : 0;
        const count = Math.min(3, wholeDrops + fracDrop);
        for (let d = 0; d < count; d++) {
          spawnRainSurfaceImpact(
            this.ctx,
            this.buffers,
            this.rainNodes.subHp,
            this.rainNodes.woodInput,
            now + Math.random() * Math.min(0.046, tickDt),
            rainI,
            rainVar,
          );
        }
      }
    } else {
      this.setLiquidParamStepped('rainEnabled', 0, now);
      this.setWorkletParam('rainDropRate', 0, now, 0.12);
    }

    // 3b. Rain Puddles
    const puddlesCfg = this.mix.puddles;
    const puddlesI = puddlesCfg.intensity / 100;
    const puddlesVar: LayerVariant = puddlesCfg.variant || 'a';
    const puddlesVarIdx = puddlesVar === 'b' ? 1 : puddlesVar === 'c' ? 2 : 0;

    if (this.puddlesNodes && puddlesCfg.enabled && puddlesCfg.level > 0) {
      const bubRate =
        puddlesVar === 'b'
          ? 3.5 + Math.pow(puddlesI, 1.15) * 62
          : puddlesVar === 'c'
            ? 2.2 + Math.pow(puddlesI, 1.15) * 38
            : 4.0 + Math.pow(puddlesI, 1.0) * 56;
      const bubGain =
        puddlesVar === 'b'
          ? 0.42 + puddlesI * 0.62
          : puddlesVar === 'c'
            ? 0.24 + puddlesI * 0.44
            : 0.48 + puddlesI * 0.32;
      const sizeProfile =
        puddlesVar === 'b'
          ? Math.min(1, 0.42 + puddlesI * 0.58)
          : puddlesVar === 'c'
            ? Math.min(1, 0.28 + puddlesI * 0.56)
            : Math.min(0.54, 0.18 + puddlesI * 0.36);
      const dropRate =
        puddlesVar === 'b'
          ? 1.8 + puddlesI * 14
          : puddlesVar === 'c'
            ? 1.2 + puddlesI * 12
            : 2.4 + puddlesI * 18;

      this.setLiquidParamStepped('puddleVariant', puddlesVarIdx, now);
      this.setWorkletParam('rainBubbleRate', bubRate, now, 0.16);
      this.setWorkletParam('rainBubbleGain', bubGain, now, 0.16);
      this.setWorkletParam('rainIntensity', sizeProfile, now, 0.2);
      this.setWorkletParam('windSuppress', windSuppress, now, 0.25);
      this.setWorkletParam('puddleDropRate', dropRate, now, 0.16);
      this.setWorkletParam('puddleIntensity', puddlesI, now, 0.18);

      // Main-thread fallback only when AudioWorklet is unavailable
      if (!this.liquidWorklet) {
        const expectedDrops = dropRate * tickDt;
        const wholeDrops = Math.floor(expectedDrops);
        const fracDrop = Math.random() < expectedDrops - wholeDrops ? 1 : 0;
        const count = Math.min(3, wholeDrops + fracDrop);
        for (let d = 0; d < count; d++) {
          spawnPuddleDrop(
            this.ctx,
            this.buffers,
            this.puddlesNodes.outGain,
            now + Math.random() * Math.min(0.046, tickDt),
            puddlesI,
            puddlesVar,
          );
        }
      }
    } else {
      this.setWorkletParam('rainBubbleRate', 0, now, 0.12);
      this.setWorkletParam('rainBubbleGain', 0, now, 0.12);
      this.setWorkletParam('puddleDropRate', 0, now, 0.12);
    }

    // 4. 4-Phase Hydraulic Swash-Locked Shoreline Gravel
    const gravelCfg = this.mix.gravel;
    const gravelI = gravelCfg.intensity / 100;
    const gravelVar: LayerVariant = gravelCfg.variant || 'a';
    const gravelVarIdx = gravelVar === 'b' ? 1 : gravelVar === 'c' ? 2 : 0;

    if (gravelCfg.enabled && gravelCfg.level > 0) {
      let swashVel = 0;
      let swashDepth = 0.45;
      let swashPhase = 0.5;

      if (wavesCfg.enabled && this.activeWaves.length > 0) {
        const leadWave = this.activeWaves[this.activeWaves.length - 1];
        const u = Math.max(0, Math.min(1, (now - leadWave.startTime) / leadWave.duration));
        const lagStart = Math.min(0.68, leadWave.peakRatio + 1.05 / Math.max(4.5, leadWave.duration));

        if (u < leadWave.peakRatio * 0.55) {
          const p = u / Math.max(0.05, leadWave.peakRatio * 0.55);
          swashPhase = p * 0.2;
          swashVel = Math.min(1, (0.35 + p * 0.65) * leadWave.amplitude);
          swashDepth = 0.78 + p * 0.22;
        } else if (u < leadWave.peakRatio * 1.15) {
          const p = (u - leadWave.peakRatio * 0.55) / Math.max(0.05, leadWave.peakRatio * 0.6);
          swashPhase = 0.2 + p * 0.25;
          swashVel = Math.max(0.05, (1 - p) * 0.75 * leadWave.amplitude);
          swashDepth = 0.68 - p * 0.42;
        } else if (u < lagStart) {
          const p =
            (u - leadWave.peakRatio * 1.15) /
            Math.max(0.04, lagStart - leadWave.peakRatio * 1.15);
          swashPhase = 0.45 + p * 0.1;
          swashVel = (0.5 - p) * 0.08;
          swashDepth = 0.26 * (1 - p * 0.65);
        } else {
          const bwU = (u - lagStart) / Math.max(0.05, 1 - lagStart);
          swashPhase = 0.55 + bwU * 0.42;
          const bwProfile = Math.sin(bwU * Math.PI) * Math.pow(1 - bwU, 0.32);
          swashVel = -Math.min(
            1,
            bwProfile * (0.78 + Math.max(backwashEnergy, leadWave.amplitude) * 0.42),
          );
          swashDepth = Math.max(0.04, 0.22 * (1 - bwU * 0.82));
        }
      } else {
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

      this.setActorsParamStepped('gravelEnabled', 1, now);
      this.setActorsParam('gravelIntensity', gravelI, now, 0.16);
      this.setActorsParamStepped('gravelVariant', gravelVarIdx, now);
      this.setActorsParam('swashVel', swashVel, now, 0.08);
      this.setActorsParam('swashDepth', swashDepth, now, 0.1);
      this.setActorsParam('swashPhase', swashPhase, now, 0.08);

      if (!this.actorsWorklet && this.gravelNodes?.shingleGain && this.gravelNodes?.rattleGain) {
        const drive = wavesCfg.enabled ? backwashEnergy : Math.max(0, -swashVel);
        const shingleMult = gravelVar === 'b' ? 0.92 : gravelVar === 'c' ? 1.15 : 1.05;
        const rattleMult = gravelVar === 'b' ? 1.05 : gravelVar === 'c' ? 1.4 : 0.78;
        const shingleTarget =
          (0.008 + Math.pow(drive, 1.3) * (0.14 + gravelI * 0.34)) * shingleMult;
        const rattleTarget =
          (0.008 + Math.pow(drive, 1.45) * (0.12 + gravelI * 0.3)) * rattleMult;
        this.gravelNodes.shingleGain.gain.setTargetAtTime(shingleTarget, now, 0.12);
        this.gravelNodes.rattleGain.gain.setTargetAtTime(rattleTarget, now, 0.12);

        if (drive > 0.18 && now >= this.nextGravelClusterAt) {
          spawnPebbleCluster(
            this.ctx,
            this.buffers,
            this.gravelNodes.outGain,
            now,
            gravelI,
            drive,
            gravelVar,
          );
          const gapBase = gravelVar === 'b' ? 0.29 : gravelVar === 'c' ? 0.36 : 0.26;
          const gap = (gapBase - gravelI * 0.17) * (0.5 + Math.random() * 1.1);
          this.nextGravelClusterAt = now + Math.max(0.055, gap);
        }
      }
    } else {
      this.setActorsParamStepped('gravelEnabled', 0, now);
    }

    // 5. Thunder
    const thunderCfg = this.mix.thunder;
    if (thunderCfg.enabled && thunderCfg.level > 0 && now >= this.nextThunderAt) {
      const ti = thunderCfg.intensity / 100;
      const thunderCost = thunderCfg.variant === 'c' ? 2.2 : 2.6 + ti * 1.4;
      if (this.attentionTokens >= thunderCost) {
        this.attentionTokens = Math.max(0, this.attentionTokens - thunderCost);
        this.triggerThunder(now);
        const minGap = 24 - ti * 17.5;
        const maxGap = 48 - ti * 31;
        this.nextThunderAt = now + minGap + Math.random() * Math.max(4, maxGap - minGap);
      } else {
        this.nextThunderAt = now + 3.0 + Math.random() * 3.0;
      }
    }

    // 6. Seagulls
    const birdsCfg = this.mix.birds;
    this.setActorsParamStepped('birdsEnabled', birdsCfg.enabled && birdsCfg.level > 0 ? 1 : 0, now);
    if (birdsCfg.enabled && birdsCfg.level > 0 && now >= this.nextBirdAt) {
      if (now < this.gullSilentUntil) {
        this.nextBirdAt = this.gullSilentUntil + 1.5 + Math.random() * 4.0;
      } else if (now < this.foghornActiveUntil) {
        this.nextBirdAt = this.foghornActiveUntil + 2.5 + Math.random() * 2.8;
      } else {
        const birdVar: LayerVariant = birdsCfg.variant || 'a';
        const birdCost = birdVar === 'c' ? 1.0 : birdVar === 'b' ? 2.0 : 1.5;
        if (this.attentionTokens >= birdCost) {
          this.attentionTokens = Math.max(0, this.attentionTokens - birdCost);
          this.triggerCoastalBird(now, false);
          const bi = birdsCfg.intensity / 100;
          const meanInterval = bi > 0.72 ? 24 + (bi - 0.72) * 32 : 28 - bi * 14;
          const uRand = Math.max(0.04, Math.min(0.98, Math.random()));
          const weibullWait = meanInterval * Math.pow(-Math.log(1 - uRand), 1 / 1.8);
          this.nextBirdAt = now + Math.max(10.5, Math.min(54, weibullWait));
        } else {
          this.nextBirdAt = now + 2.5 + Math.random() * 3.0;
        }
      }
    }

    // 7. Pneumatic Foghorns
    const fogCfg = this.mix.foghorn;
    if (fogCfg.enabled && fogCfg.level > 0) {
      const fi = fogCfg.intensity / 100;
      const fogVar: LayerVariant = fogCfg.variant || 'a';

      if (now >= this.nextFoghornAt) {
        const fogCost = 1.0;
        if (this.foghornGroupStep === 0 && this.attentionTokens < fogCost) {
          this.nextFoghornAt = now + 3.0 + Math.random() * 2.5;
        } else {
          if (this.foghornGroupStep === 0) {
            this.attentionTokens = Math.max(0, this.attentionTokens - fogCost);
          }
          const atmosFadeMult = Math.pow(10, this.fogFadeDb / 20);
          if (fogVar === 'a') {
            this.triggerFoghorn(now, fi, fogVar, 2.35, atmosFadeMult);
            if (this.foghornGroupStep === 0) {
              this.foghornGroupStep = 1;
              this.nextFoghornAt = now + 4.45;
            } else {
              this.foghornGroupStep = 0;
              this.nextFoghornAt = now + (28 - fi * 10) + Math.random() * 6;
            }
          } else if (fogVar === 'b') {
            if (this.foghornGroupStep === 0) {
              this.triggerFoghorn(now, fi, fogVar, 4.3, atmosFadeMult);
              if (fi > 0.48 && Math.random() < 0.6) {
                this.foghornGroupStep = 1;
                this.nextFoghornAt = now + 5.7;
              } else {
                this.nextFoghornAt = now + (36 - fi * 13) + Math.random() * 12;
              }
            } else if (this.foghornGroupStep === 1) {
              this.triggerFoghorn(now, fi, fogVar, 1.15, atmosFadeMult);
              this.foghornGroupStep = 2;
              this.nextFoghornAt = now + 2.3;
            } else {
              this.triggerFoghorn(now, fi, fogVar, 1.15, atmosFadeMult);
              this.foghornGroupStep = 0;
              this.nextFoghornAt = now + (38 - fi * 14) + Math.random() * 14;
            }
          } else {
            this.foghornGroupStep = 0;
            this.triggerFoghorn(now, fi, fogVar, 3.0 + Math.random() * 0.9, atmosFadeMult);
            this.nextFoghornAt = now + (26 - fi * 10) + Math.random() * 12;
          }
        }
      }
    }

    // 8. Cast-Bronze Harbor Bell Buoy (independent layer)
    const bellsCfg = this.mix.bells;
    if (bellsCfg.enabled && bellsCfg.level > 0) {
      const bi = bellsCfg.intensity / 100;
      const bellVar: LayerVariant = bellsCfg.variant || 'a';
      const bellVarIdx = bellVar === 'b' ? 1 : bellVar === 'c' ? 2 : 0;
      const seaSwellDrive = wavesCfg.enabled
        ? Math.min(1, 0.16 + wi * 0.48 + waveEnergy * 0.42)
        : 0.2 + bi * 0.56;

      this.setActorsParamStepped('bellEnabled', 1, now);
      this.setActorsParam('bellIntensity', bi, now, 0.18);
      this.setActorsParamStepped('bellVariant', bellVarIdx, now);
      this.setActorsParam('seaSwell', seaSwellDrive, now, 0.2);

      if (!this.actorsWorklet && this.bellsOutGain && now >= this.nextBellAt) {
        spawnHarborBellFallback(
          this.ctx,
          this.buffers,
          this.bellsOutGain,
          now,
          bi,
          bellVar,
          this.sporadicTracker,
        );
        const minGap = 7.5 - bi * 3.8;
        const maxGap = 16 - bi * 7.5;
        this.nextBellAt = now + minGap + Math.random() * Math.max(2.5, maxGap - minGap);
      }
    } else {
      this.setActorsParamStepped('bellEnabled', 0, now);
    }
  }

  private triggerThunder(time: number): void {
    if (!this.ctx || !this.buffers || !this.thunderOutGain) return;
    const intensity = this.mix.thunder.intensity / 100;
    const variant: LayerVariant = this.mix.thunder.variant || 'a';
    const result = spawnThunderEvent(
      this.ctx,
      this.buffers,
      this.thunderOutGain,
      time,
      intensity,
      variant,
      this.sporadicTracker,
    );
    this.telemetry.lightningFlash = result.flashStrength;
    this.telemetry.lastThunderAt = performance.now();
    if (result.distKm < 4.5 || intensity > 0.45) {
      this.thunderDuckUntil = Math.max(this.thunderDuckUntil, result.start + 2.4 + intensity * 1.4);
      this.gullSilentUntil = Math.max(this.gullSilentUntil, result.start + 12 + Math.random() * 5);
    }
  }

  private triggerFoghorn(
    time: number,
    intensity: number,
    variant: LayerVariant,
    durOverride?: number,
    atmosFadeMult = 1.0,
  ): void {
    if (!this.ctx || !this.buffers || !this.foghornOutGain) return;
    const {dur} = spawnFoghornEvent(
      this.ctx,
      this.buffers,
      this.foghornOutGain,
      time,
      intensity,
      variant,
      durOverride,
      this.sporadicTracker,
      atmosFadeMult,
    );
    this.foghornActiveUntil = Math.max(this.foghornActiveUntil, time + dur + 1.3);
  }

  private triggerCoastalBird(time: number, isManualAudition = false): void {
    if (!this.ctx || !this.buffers || !this.birdsOutGain) return;
    const intensity = this.mix.birds.intensity / 100;
    const variant: LayerVariant = this.mix.birds.variant || 'a';

    if (variant === 'c' && !isManualAudition && Math.random() < 0.42) {
      spawnSandpiperPeeps(this.ctx, this.birdsOutGain, time, this.sporadicTracker);
      return;
    }

    if (this.actorsWorklet) {
      const {endTime, isClose} = scheduleCoastalGullPhrase(
        (at, msg) => this.queueActorMessage(at, msg),
        time,
        intensity,
        variant,
        isManualAudition,
      );
      if (isClose) {
        this.gullPresenceDuckUntil = Math.max(this.gullPresenceDuckUntil, endTime + 0.25);
      }
      return;
    }

    spawnFallbackGullCall(
      this.ctx,
      this.buffers,
      this.birdsOutGain,
      time,
      variant,
      this.sporadicTracker,
    );
    if (variant !== 'c') {
      this.gullPresenceDuckUntil = Math.max(this.gullPresenceDuckUntil, time + 0.75);
    }
  }
}
