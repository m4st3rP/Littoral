import {
  computeModePoleRadius,
  expDecayCoeff,
  fastCosHalfTurn,
  fastTanh,
  onePoleAlpha,
  strouhalNumber,
} from '../dspMath';
import {ACTORS_WORKLET_PARAM_DESCRIPTORS} from '../workletParams';

interface SvfState {
  ic1: number;
  ic2: number;
  a1: number;
  a2: number;
  a3: number;
  k: number;
}

interface BirdVoice {
  active: boolean;
  draining: boolean;
  drainRemaining: number;
  t: number;
  dur: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  gamma1: number;
  gamma2: number;
  alpha: number;
  betaStart: number;
  betaPeak: number;
  betaEnd: number;
  peakRatio: number;
  eps: number;
  eta: number;
  gain: number;
  breathAmt: number;
  trachBuf: Float32Array;
  trachWr: number;
  trachDelay: number;
  trachRefl: number;
  trachLp: number;
  oecSvf: SvfState;
  beakHp: SvfState;
  isoLp: SvfState;
  dopBuf: Float32Array;
  dopWr: number;
  lastDelaySamp: number;
  lastAtten: number;
  x0: number;
  vx: number;
  y0: number;
  z0: number;
  rMin: number;
  panStart: number;
  panEnd: number;
}

interface BirdCallMessage {
  type: 'birdCall';
  dur?: number;
  gamma?: number;
  asym?: number;
  alpha?: number;
  betaStart?: number;
  betaPeak?: number;
  betaEnd?: number;
  peakRatio?: number;
  eps?: number;
  eta?: number;
  gain?: number;
  breathAmt?: number;
  vtl?: number;
  trachRefl?: number;
  oecFreq?: number;
  oecQ?: number;
  beakHp?: number;
  isoLp?: number;
  vx?: number;
  x0?: number;
  y0?: number;
  z0?: number;
  panStart?: number;
  panEnd?: number;
  delaySec?: number;
}

interface BellStrikeMessage {
  type: 'bellStrike';
  tapper?: number;
  velocity?: number;
  variant?: number;
  delaySec?: number;
}

interface ClearQueueMessage {
  type: 'clearQueue';
}

type SchedulableActorMessage = BirdCallMessage | BellStrikeMessage;
type ActorPortMessage = SchedulableActorMessage | ClearQueueMessage;

/**
 * Typed AudioWorkletProcessor ('littoral-actors-processor') implementing:
 * - Output 0 (Stereo): Coastal Wind Engine (Selfridge/Farnell/Corcos)
 * - Output 1 (Stereo): Swash-Locked Shoreline Gravel Engine (Conan ARMA + PhISM + Thorne)
 * - Output 2 (Stereo): Float32-Safe 24-Resonator Cast-Bronze Harbor Bell Buoy + 4-Tapper ODE
 * - Output 3 (Stereo): Dual-Voice Mindlin RK4 Avian Syrinx + Open-Open Tracheal Waveguide + Doppler
 *
 * Includes click-free smooth output gating, resonator reset when fully muted,
 * Doppler delay-tail draining, and block-rate beta/Doppler/panning computation.
 */
export class LittoralActorsProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors(): AudioParamDescriptor[] {
    return ACTORS_WORKLET_PARAM_DESCRIPTORS.map((d) => ({...d}));
  }

  private seedL = 0x7a2b5c91;
  private seedR = 0x3f8d1e47;
  private seedE = 0x91e10da5;

  private readonly ctrlStep = Math.max(1, Math.round(sampleRate / 200));
  private ctrlCounter = 0;
  private readonly ctrlDt = this.ctrlStep / sampleRate;
  private readonly trachLpAlpha = onePoleAlpha(5800, sampleRate);
  private readonly soundLevelDecay = expDecayCoeff(0.00064, sampleRate);
  private readonly clankDecay = expDecayCoeff(0.0009, sampleRate);
  private simTime = 17.3;
  private pendingEvents: Array<{remSamples: number; msg: SchedulableActorMessage}> = [];

  // Smooth internal per-output click-free gates (avoid hard zero cutoffs)
  private windGate = 0;
  private gravGate = 0;
  private bellGate = 0;
  private birdGate = 0;
  private bellStateResetDone = true;
  private bellModeActive = false;

  // Wind state
  private ouSynoptic = 0;
  private ouGust = 0;
  private ouMed = 0;
  private ouSquall = 0;
  private readonly gustBuf = new Float32Array(256).fill(0.5);
  private gustWr = 0;
  private wAmbHpL = this.makeSvf();
  private wAmbHpR = this.makeSvf();
  private wAmbBpL = this.makeSvf();
  private wAmbBpR = this.makeSvf();
  private wire1F1 = this.makeSvf();
  private wire1F2 = this.makeSvf();
  private wire1F3 = this.makeSvf();
  private wire2F1 = this.makeSvf();
  private wire2F2 = this.makeSvf();
  private wire2F3 = this.makeSvf();
  private cavL1 = this.makeSvf();
  private cavL2 = this.makeSvf();
  private cavR1 = this.makeSvf();
  private cavR2 = this.makeSvf();
  private grassL = this.makeSvf();
  private grassR = this.makeSvf();
  private leafL = this.makeSvf();
  private leafR = this.makeSvf();
  private tblHpL = this.makeSvf();
  private tblHpR = this.makeSvf();
  private tblLpL = this.makeSvf();
  private tblLpR = this.makeSvf();
  private tblPkL = this.makeSvf();
  private tblPkR = this.makeSvf();
  private wAmbGain = 0;
  private wWire1Gain = 0;
  private wWire2Gain = 0;
  private wCavGain = 0;
  private wGrassGain = 0;
  private wLeafGain = 0;
  private wTblGain = 0;

  // Gravel state
  private readonly conanCount = 3;
  private readonly cNext = new Float32Array([0.02, 0.04, 0.07]);
  private readonly cAmpState = new Float32Array(3);
  private readonly cAmpPrevW = new Float32Array(3);
  private readonly cDtState = new Float32Array(3);
  private readonly cDtPrevW = new Float32Array(3);
  // Normalized half-turn phases in [-1, 1) for fastCosHalfTurn amplitude modulation
  private readonly cModPhase = new Float32Array([0, 0.67, -0.63]);
  private readonly cPulseRem = new Int32Array(3);
  private readonly cPulseLen = new Int32Array([1, 1, 1]);
  private readonly cPulseAmp = new Float32Array(3);
  private readonly cPanL = new Float32Array([0.85, 0.71, 0.52]);
  private readonly cPanR = new Float32Array([0.52, 0.71, 0.85]);
  private readonly cResA: SvfState[] = [this.makeSvf(), this.makeSvf(), this.makeSvf()];
  private readonly cResB: SvfState[] = [this.makeSvf(), this.makeSvf(), this.makeSvf()];
  private shakeEnergy = 0;
  private soundLevelL = 0;
  private soundLevelR = 0;
  private phismL = this.makeSvf();
  private phismR = this.makeSvf();
  private percL = this.makeSvf();
  private percR = this.makeSvf();
  private gravExpLpL = this.makeSvf();
  private gravExpLpR = this.makeSvf();
  private gravHpL = this.makeSvf();
  private gravHpR = this.makeSvf();
  private readonly gSizes = [0.24, 0.48, 0.85];
  private gVel = 0;
  private gActiveGain = 0;
  private gModDepthScale = 1.0;
  private gStoneTriggersActive = true;
  private gPercolationGain = 0;
  private lastGravVar = -1;
  private lastGravI = -1;

  // Bell buoy state
  private readonly bRatios = new Float32Array([
    0.5, 1.0, 1.194, 1.505, 2.0, 2.512, 3.008, 3.485, 4.012, 4.96, 6.08, 7.92,
  ]);
  private readonly bT60 = new Float32Array([
    16.5, 8.2, 7.1, 4.8, 4.1, 2.8, 2.05, 1.65, 1.35, 0.85, 0.58, 0.38,
  ]);
  private readonly bGain = new Float32Array([
    0.46, 0.36, 0.52, 0.26, 0.82, 0.22, 0.58, 0.18, 0.46, 0.15, 0.11, 0.08,
  ]);
  private readonly bWarble = new Float32Array([
    0.45, 0.65, 0.82, 1.08, 1.45, 1.85, 2.18, 2.45, 2.85, 3.4, 4.05, 4.75,
  ]);
  private readonly bMerid = new Float32Array([2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8]);
  private readonly bPhi0 = new Float32Array([
    0.12, 0.71, 1.24, 0.45, 1.88, 0.93, 2.15, 0.31, 1.52, 2.6, 0.84, 1.95,
  ]);
  private readonly bDetune = new Float32Array([
    0.994, 1.006, 0.991, 1.012, 1.0, 0.989, 1.008, 0.993, 1.004, 0.988, 1.011, 0.995,
  ]);
  private readonly nModes = 24;
  private readonly mS1 = new Float32Array(24);
  private readonly mS2 = new Float32Array(24);
  private readonly mCos = new Float32Array(24);
  private readonly mSin = new Float32Array(24);
  private readonly mR = new Float32Array(24);
  private readonly mRChoke = new Float32Array(24);
  private readonly mG = new Float32Array(24);
  private readonly mTapW = new Float32Array(24).fill(0.707);
  private bellLastVariant = -1;
  private bellPrime = 293.7;
  private bellChokeSamples = 0;
  private impIdx = 0;
  private impLen = 0;
  private impAmp = 0;
  private clankRem = 0;
  private clankAmp = 0;
  private clankBp = this.makeSvf();
  private bellAirLp = this.makeSvf();
  private bellPanL = 0.82;
  private bellPanR = 0.58;
  private hullPhiX = 0;
  private hullVelX = 0;
  private hullPhiY = 0;
  private hullVelY = 0;
  private readonly tapPsi = new Float32Array(4);
  private readonly tapVel = new Float32Array(4);
  private readonly tapCooldown = new Float32Array(4);
  private readonly jwFreq = new Float32Array([0.62, 0.74, 0.85, 0.97, 1.12, 1.29, 1.48, 1.71]);
  private readonly jwAmp = new Float32Array([0.14, 0.24, 0.28, 0.21, 0.16, 0.12, 0.08, 0.06]);
  private readonly jwDir = new Float32Array([0.1, -0.35, 0.22, 0.68, -0.52, 0.91, -0.84, 0.45]);
  private readonly jwPh = new Float32Array([0.4, 1.9, 3.1, 4.8, 0.9, 2.6, 5.2, 1.3]);

  // Bird voices (4-voice polyphony prevents voice-stealing during Weibull-Hawkes flock replies)
  private readonly birdPoolSize = 4;
  private readonly birdVoices: BirdVoice[] = [];

  constructor() {
    super();
    this.initWind();
    this.initGravel();
    this.initBell();
    this.initBirds();

    this.port.onmessage = (ev: MessageEvent<ActorPortMessage>) => {
      const msg = ev.data;
      if (!msg || !msg.type) return;
      if (msg.type === 'clearQueue') {
        this.pendingEvents.length = 0;
        return;
      }
      const delaySec = typeof msg.delaySec === 'number' && Number.isFinite(msg.delaySec) ? msg.delaySec : 0;
      if (delaySec > 0.001) {
        if (this.pendingEvents.length < 64) {
          this.pendingEvents.push({
            remSamples: Math.round(delaySec * sampleRate),
            msg,
          });
        }
        return;
      }
      this.dispatchActorMessage(msg);
    };
  }

  private dispatchActorMessage(msg: SchedulableActorMessage): void {
    if (msg.type === 'bellStrike') {
      this.triggerBellStrike(msg.tapper ?? 0, msg.velocity ?? 0.32, msg.variant ?? 0);
    } else if (msg.type === 'birdCall') {
      this.triggerBirdCall(msg);
    }
  }

  private randL(): number {
    let x = this.seedL | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedL = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  private randR(): number {
    let x = this.seedR | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedR = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  private randE(): number {
    let x = this.seedE | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seedE = x;
    return ((x >>> 0) + 0.5) / 4294967296;
  }

  private randn(): number {
    return (this.randE() + this.randE() + this.randE() - 1.5) * 1.1547;
  }

  private makeSvf(): SvfState {
    return {ic1: 0, ic2: 0, a1: 0, a2: 0, a3: 0, k: 1};
  }

  private tuneSvf(s: SvfState, fc: number, Q: number): void {
    const clampedFc = Math.max(18, Math.min(sampleRate * 0.44, fc));
    const g = Math.tan((Math.PI * clampedFc) / sampleRate);
    const k = 1.0 / Math.max(0.5, Q);
    const a1 = 1.0 / (1.0 + g * (g + k));
    s.a1 = a1;
    s.a2 = g * a1;
    s.a3 = g * s.a2;
    s.k = k;
  }

  private stepSvfBP(s: SvfState, x: number): number {
    const v3 = x - s.ic2;
    const v1 = s.a1 * s.ic1 + s.a2 * v3;
    const v2 = s.ic2 + s.a2 * s.ic1 + s.a3 * v3;
    s.ic1 = 2.0 * v1 - s.ic1;
    s.ic2 = 2.0 * v2 - s.ic2;
    return s.k * v1;
  }

  private stepSvfLP(s: SvfState, x: number): number {
    const v3 = x - s.ic2;
    const v1 = s.a1 * s.ic1 + s.a2 * v3;
    const v2 = s.ic2 + s.a2 * s.ic1 + s.a3 * v3;
    s.ic1 = 2.0 * v1 - s.ic1;
    s.ic2 = 2.0 * v2 - s.ic2;
    return v2;
  }

  private stepSvfHP(s: SvfState, x: number): number {
    const v3 = x - s.ic2;
    const v1 = s.a1 * s.ic1 + s.a2 * v3;
    const v2 = s.ic2 + s.a2 * s.ic1 + s.a3 * v3;
    s.ic1 = 2.0 * v1 - s.ic1;
    s.ic2 = 2.0 * v2 - s.ic2;
    return x - s.k * v1 - v2;
  }

  private initWind(): void {
    this.tuneSvf(this.wAmbHpL, 120, 0.707);
    this.tuneSvf(this.wAmbHpR, 120, 0.707);
    this.tuneSvf(this.leafL, 4050, 1.7);
    this.tuneSvf(this.leafR, 3920, 1.7);
    this.tuneSvf(this.tblHpL, 22, 0.707);
    this.tuneSvf(this.tblHpR, 22, 0.707);
    this.tuneSvf(this.tblLpL, 62, 0.707);
    this.tuneSvf(this.tblLpR, 65, 0.707);
    this.tuneSvf(this.tblPkL, 42, 1.35);
    this.tuneSvf(this.tblPkR, 46, 1.35);
  }

  private sampleGustDelayed(ms: number): number {
    const off = Math.min(250, Math.max(0, Math.round(ms * 0.2)));
    const idx = (this.gustWr - off + 256) & 255;
    return this.gustBuf[idx];
  }

  private updateWindControl(intensity: number, variant: number): void {
    const dt = this.ctrlDt;
    // Beaufort 0-1 calm light air (0.35 m/s) at 0% -> 9.1 m/s fresh breeze at 50% -> 20.5 m/s gale at 100%
    const u0 = 0.35 + Math.pow(intensity, 1.2) * 20.15;
    const sqrtDt = Math.sqrt(dt);

    this.ouSynoptic +=
      (-this.ouSynoptic / 28.0) * dt + (0.05 + intensity * 1.05) * sqrtDt * this.randn();
    this.ouGust += (-this.ouGust / 5.8) * dt + (0.07 + intensity * 2.68) * sqrtDt * this.randn();
    this.ouMed += (-this.ouMed / 1.35) * dt + (0.035 + intensity * 1.6) * sqrtDt * this.randn();
    this.ouSquall +=
      (-this.ouSquall / 0.22) * dt + (0.015 + intensity * 1.365) * sqrtDt * this.randn();

    const uNow = Math.max(
      0.15,
      Math.min(
        28.0,
        u0 + this.ouSynoptic + this.ouGust + this.ouMed * 0.65 + this.ouSquall * 0.35,
      ),
    );
    this.gustWr = (this.gustWr + 1) & 255;
    this.gustBuf[this.gustWr] = uNow;

    const u0ms = uNow;
    const u100 = this.sampleGustDelayed(100);
    const u350 = this.sampleGustDelayed(350);
    const u400 = this.sampleGustDelayed(400);
    const u1000 = this.sampleGustDelayed(1000);
    const rhoOverMu = 67679.56;

    const ambFc =
      (variant === 2 ? 240 : 310) + Math.min(1, u0ms / 22.0) * (variant === 2 ? 340 : 690);
    this.tuneSvf(this.wAmbBpL, ambFc, variant === 2 ? 0.85 : 1.05);
    this.tuneSvf(this.wAmbBpR, ambFc * 1.03, variant === 2 ? 0.85 : 1.05);
    // Whisper-soft ambient floor at 0% (-22.7 dB vs 50%) while preserving exact 0.231 calibrated gain at 50%
    const calmFloor = 0.036 + Math.pow(intensity, 0.68) * 0.425;
    const speedMod = 0.46 + Math.min(1.0, u0ms / 16.0) * 0.54;
    const ambScale = variant === 1 ? 0.68 : variant === 2 ? 0.92 : 1.0;
    this.wAmbGain = calmFloor * speedMod * ambScale;

    const d1 = 0.006;
    const Re1 = rhoOverMu * d1 * u100;
    const fl1 = Math.max(140, Math.min(2200, (strouhalNumber(Re1) * u100) / d1));
    const q1 = 12 + 20 * Math.exp(-Re1 / 6500);
    this.tuneSvf(this.wire1F1, fl1, q1);
    this.tuneSvf(this.wire1F2, fl1 * 2.0, q1 * 0.85);
    this.tuneSvf(this.wire1F3, fl1 * 3.0, q1 * 0.8);

    const d2 = 0.012;
    const Re2 = rhoOverMu * d2 * u1000;
    const fl2 = Math.max(95, Math.min(1400, (strouhalNumber(Re2) * u1000) / d2));
    const q2 = 11 + 18 * Math.exp(-Re2 / 11000);
    this.tuneSvf(this.wire2F1, fl2, q2);
    this.tuneSvf(this.wire2F2, fl2 * 2.0, q2 * 0.85);
    this.tuneSvf(this.wire2F3, fl2 * 3.0, q2 * 0.8);

    const wireGate1 = Math.max(0, (u100 - 4.2) / 16.0);
    const wireGate2 = Math.max(0, (u1000 - 3.8) / 16.0);
    const wireMult = variant === 0 ? 1.0 : variant === 1 ? 0.28 : 0.0;
    this.wWire1Gain = Math.pow(wireGate1, 1.55) * 0.13 * wireMult;
    this.wWire2Gain = Math.pow(wireGate2, 1.45) * 0.145 * wireMult;

    const cavGate = 1.0 / (1.0 + Math.exp(-(u350 - 11.2) * 0.72));
    const cavFcL = 290 + Math.min(1, u350 / 24.0) * 640;
    const cavFcR = 355 + Math.min(1, u1000 / 24.0) * 690;
    const cavQ = variant === 2 ? 14 : 24;
    this.tuneSvf(this.cavL1, cavFcL, cavQ);
    this.tuneSvf(this.cavL2, cavFcL * 1.008, cavQ * 0.85);
    this.tuneSvf(this.cavR1, cavFcR, cavQ);
    this.tuneSvf(this.cavR2, cavFcR * 0.992, cavQ * 0.85);
    const cavMult = variant === 0 ? 0.1 : variant === 1 ? 0.04 : 0.075;
    this.wCavGain = cavGate * Math.max(0, intensity - 0.25) * cavMult;

    const dGrass = 0.0025;
    const ReG = rhoOverMu * dGrass * u400;
    const fGrass = Math.max(480, Math.min(2400, (strouhalNumber(ReG) * u400) / dGrass));
    const qGrass = 2.8 + 4.5 * Math.exp(-ReG / 2800);
    this.tuneSvf(this.grassL, fGrass, qGrass);
    this.tuneSvf(this.grassR, fGrass * 1.05, qGrass);
    const folGate = Math.max(0, (u400 - 0.6) / 16.5);
    const folIntensityScale = 0.05 + 0.95 * Math.min(1, intensity * 2.0);
    const folEnv = folIntensityScale * (0.06 + Math.pow(folGate, 0.95) * 0.94);
    const grassMult = variant === 1 ? 0.28 : variant === 0 ? 0.065 : 0.025;
    const leafMult = variant === 1 ? 0.17 : variant === 0 ? 0.03 : 0.0;
    this.wGrassGain = folEnv * grassMult;
    this.wLeafGain = Math.pow(folEnv, 1.15) * leafMult;

    const tblExcess = Math.max(0, (u0ms - (variant === 2 ? 7.2 : 9.8)) / 12.0);
    const tblMult = variant === 2 ? 0.72 : variant === 0 ? 0.36 : 0.2;
    this.wTblGain = Math.min(0.85, tblExcess * tblExcess * tblMult);
  }

  private initGravel(): void {
    this.tuneSvf(this.phismL, 4800, 3.2);
    this.tuneSvf(this.phismR, 5600, 3.4);
    this.tuneSvf(this.percL, 4600, 1.15);
    this.tuneSvf(this.percR, 6100, 1.15);
    this.tuneSvf(this.gravHpL, 205, 0.707);
    this.tuneSvf(this.gravHpR, 205, 0.707);
    this.tuneSvf(this.gravExpLpL, 2600, 0.65);
    this.tuneSvf(this.gravExpLpR, 2600, 0.65);
  }

  private updateGravelControl(
    intensity: number,
    variant: number,
    swashVel: number,
    swashDepth: number,
    swashPhase: number,
  ): void {
    const absV = Math.abs(swashVel);
    this.gVel = absV;

    let phaseGain = 0;
    let expFc = 1400;
    if (swashPhase < 0.2) {
      // Phase 1: Breaking Bore (muffled beneath bore impact)
      phaseGain = (variant === 2 ? 0.38 : 0.18) * absV;
      expFc = 1250;
      this.gModDepthScale = 0.35;
      this.gStoneTriggersActive = true;
      this.gPercolationGain = 0;
    } else if (swashPhase < 0.45) {
      // Phase 2: Submerged Uprush (low Conan modulation depth under advancing foam)
      phaseGain = 0.42 * absV;
      expFc = 1550 + (1 - swashDepth) * 1100;
      this.gModDepthScale = 0.32;
      this.gStoneTriggersActive = true;
      this.gPercolationGain = 0;
    } else if (swashPhase < 0.55) {
      // Phase 3: Runup Apex (stone triggers drop to zero; subtle porous-bed percolation trickle)
      phaseGain = 0.05;
      expFc = 8200;
      this.gModDepthScale = 0.2;
      this.gStoneTriggersActive = false;
      this.gPercolationGain = 0.13 * (0.45 + intensity * 0.55);
    } else {
      // Phase 4: Exposed Backwash Drag (peak shingle prominence; exposure LPF opens inversely with depth)
      phaseGain = Math.min(1.15, (0.35 + absV * 0.88) * (1.0 - swashDepth * 0.45));
      const maxFc = variant === 2 ? 3400 : variant === 1 ? 6800 : 8800;
      expFc = 2200 + (1.0 - swashDepth) * (maxFc - 2200);
      this.gModDepthScale = 1.0;
      this.gStoneTriggersActive = true;
      this.gPercolationGain = 0;
    }

    this.gActiveGain = phaseGain * (0.42 + intensity * 0.72);
    this.tuneSvf(this.gravExpLpL, expFc, 0.65);
    this.tuneSvf(this.gravExpLpR, expFc * 1.03, 0.65);

    if (variant !== this.lastGravVar || Math.abs(intensity - this.lastGravI) > 0.005) {
      this.lastGravVar = variant;
      this.lastGravI = intensity;
      if (variant === 2) {
        this.gSizes[0] = 0.55;
        this.gSizes[1] = 0.78;
        this.gSizes[2] = 1.05;
        this.tuneSvf(this.cResA[0], 1120 - intensity * 240, 8.5);
        this.tuneSvf(this.cResB[0], 1680 - intensity * 320, 10.0);
        this.tuneSvf(this.cResA[1], 740 - intensity * 160, 9.5);
        this.tuneSvf(this.cResB[1], 1180 - intensity * 210, 11.0);
        this.tuneSvf(this.cResA[2], 460 - intensity * 90, 10.5);
        this.tuneSvf(this.cResB[2], 790 - intensity * 140, 11.5);
        this.tuneSvf(this.phismL, 2200, 3.6);
        this.tuneSvf(this.phismR, 2650, 3.8);
      } else if (variant === 1) {
        this.gSizes[0] = 0.34;
        this.gSizes[1] = 0.52;
        this.gSizes[2] = 0.74;
        this.tuneSvf(this.cResA[0], 2650 - intensity * 420, 11.0);
        this.tuneSvf(this.cResB[0], 3850 - intensity * 550, 12.0);
        this.tuneSvf(this.cResA[1], 1780 - intensity * 300, 10.5);
        this.tuneSvf(this.cResB[1], 2720 - intensity * 420, 11.5);
        this.tuneSvf(this.cResA[2], 1180 - intensity * 220, 9.5);
        this.tuneSvf(this.cResB[2], 1840 - intensity * 310, 10.5);
        this.tuneSvf(this.phismL, 3600, 3.8);
        this.tuneSvf(this.phismR, 4300, 4.0);
      } else {
        this.gSizes[0] = 0.22;
        this.gSizes[1] = 0.4;
        this.gSizes[2] = 0.62;
        this.tuneSvf(this.cResA[0], 3650 - intensity * 600, 7.5);
        this.tuneSvf(this.cResB[0], 5150 - intensity * 750, 8.5);
        this.tuneSvf(this.cResA[1], 2350 - intensity * 420, 8.5);
        this.tuneSvf(this.cResB[1], 3500 - intensity * 560, 9.5);
        this.tuneSvf(this.cResA[2], 1450 - intensity * 280, 9.0);
        this.tuneSvf(this.cResB[2], 2220 - intensity * 380, 10.0);
        this.tuneSvf(this.phismL, 4800, 3.4);
        this.tuneSvf(this.phismR, 5600, 3.6);
      }
    }

    this.shakeEnergy =
      this.shakeEnergy * 0.91 + absV * absV * phaseGain * (0.14 + intensity * 0.24);
  }

  private initBell(): void {
    this.tuneSvf(this.clankBp, 5200, 1.4);
    this.tuneSvf(this.bellAirLp, 3600, 0.65);
    this.retuneBell(0);
  }

  private resetBellResonators(): void {
    this.mS1.fill(0);
    this.mS2.fill(0);
    this.bellAirLp.ic1 = 0;
    this.bellAirLp.ic2 = 0;
    this.impIdx = 0;
    this.impLen = 0;
    this.clankRem = 0;
    this.bellChokeSamples = 0;
    this.bellModeActive = false;
    this.bellStateResetDone = true;
  }

  private retuneBell(variant: number): void {
    const variantChanged = this.bellLastVariant !== -1 && this.bellLastVariant !== variant;
    this.bellLastVariant = variant;
    if (variantChanged) {
      this.resetBellResonators();
    }
    this.bellPrime = variant === 1 ? 212.0 : variant === 2 ? 372.0 : 293.7;
    const decayScale = variant === 1 ? 1.25 : variant === 2 ? 0.78 : 1.0;
    const airCut = variant === 2 ? 1650 : variant === 1 ? 2350 : 3200;
    this.tuneSvf(this.bellAirLp, airCut, 0.65);

    for (let k = 0; k < 12; k++) {
      const fBase = this.bellPrime * this.bRatios[k] * this.bDetune[k];
      const df = this.bWarble[k] * (variant === 1 ? 0.72 : 1.0);
      const t60 = Math.max(0.22, this.bT60[k] * decayScale);

      const r = computeModePoleRadius(t60, sampleRate, 1.0);
      const rC = computeModePoleRadius(t60, sampleRate, 4.2);

      for (let d = 0; d < 2; d++) {
        const idx = k * 2 + d;
        const f = Math.min(sampleRate * 0.44, fBase + (d === 1 ? df : 0));
        const w = (2.0 * Math.PI * f) / sampleRate;
        this.mCos[idx] = Math.cos(w);
        this.mSin[idx] = Math.sin(w);
        this.mR[idx] = r;
        this.mRChoke[idx] = rC;
        this.mG[idx] = this.bGain[k] * (d === 0 ? 1.0 : 0.88);
      }
    }
  }

  private triggerBellStrike(tapperIdx: number, velocity: number, variant: number): void {
    if (variant !== this.bellLastVariant) {
      this.retuneBell(variant);
    }
    this.bellStateResetDone = false;
    this.bellModeActive = true;
    const vNorm = Math.max(0.12, Math.min(1.0, velocity / 0.42));
    const widthSec = 0.00028 + Math.pow(1.0 - vNorm, 1.3) * 0.00095;
    this.impLen = Math.max(10, Math.round(widthSec * sampleRate));
    this.impIdx = 0;
    this.impAmp = (0.045 + vNorm * 0.14) * (18.0 / Math.max(12, this.impLen));
    this.clankRem = Math.round(0.0024 * sampleRate);
    this.clankAmp = 0.045 * vNorm * vNorm;

    const thetaTap = (tapperIdx & 3) * (Math.PI * 0.5) + (this.randE() - 0.5) * 0.08;
    for (let k = 0; k < 12; k++) {
      const ang = this.bMerid[k] * (thetaTap - this.bPhi0[k]);
      this.mTapW[k * 2] = Math.cos(ang);
      this.mTapW[k * 2 + 1] = Math.sin(ang);
    }

    const pan =
      0.22 + (variant === 1 ? -0.45 : variant === 2 ? 0.35 : 0.0) + this.hullPhiX * 0.5;
    const th = (Math.max(-0.85, Math.min(0.85, pan)) * 0.5 + 0.5) * 1.5707963;
    this.bellPanL = Math.cos(th);
    this.bellPanR = Math.sin(th);
  }

  private updateBellBuoyPhysics(intensity: number, variant: number, seaSwell: number): void {
    if (variant !== this.bellLastVariant) {
      this.retuneBell(variant);
    }
    const dt = this.ctrlDt;
    const t = this.simTime;

    const slopeScale =
      (0.055 + intensity * 0.095 + seaSwell * 0.045) * (variant === 1 ? 0.78 : 1.0);
    let ax = 0;
    let ay = 0;
    for (let i = 0; i < 8; i++) {
      const s = Math.sin(this.jwFreq[i] * t + this.jwPh[i]) * this.jwAmp[i];
      ax += s * Math.cos(this.jwDir[i]);
      ay += s * Math.sin(this.jwDir[i]) * 0.58;
    }
    ax *= slopeScale;
    ay *= slopeScale;

    const wb = variant === 1 ? 1.38 : 1.68;
    const zb = 0.22;
    const accX = wb * wb * (ax - this.hullPhiX) - 2.0 * zb * wb * this.hullVelX;
    const accY = wb * wb * (ay - this.hullPhiY) - 2.0 * zb * wb * this.hullVelY;
    this.hullVelX += accX * dt;
    this.hullPhiX += this.hullVelX * dt;
    this.hullVelY += accY * dt;
    this.hullPhiY += this.hullVelY * dt;

    const wt = 4.67;
    const zt = 0.08;
    const ka = 0.85;
    const thetaC = (variant === 1 ? 0.2 : 0.185) - intensity * 0.058;
    const vMin = 0.115;

    for (let k = 0; k < 4; k++) {
      if (this.tapCooldown[k] > 0) this.tapCooldown[k] -= dt;
      const phiK =
        k === 0
          ? this.hullPhiX
          : k === 1
            ? this.hullPhiY
            : k === 2
              ? -this.hullPhiX
              : -this.hullPhiY;
      const ddpK = k === 0 ? accX : k === 1 ? accY : k === 2 ? -accX : -accY;

      const psiAcc =
        -wt * wt * (this.tapPsi[k] - phiK) - 2.0 * zt * wt * this.tapVel[k] - ka * ddpK;
      this.tapVel[k] += psiAcc * dt;
      this.tapPsi[k] += this.tapVel[k] * dt;

      if (this.tapPsi[k] >= thetaC) {
        this.tapPsi[k] = thetaC;
        if (this.tapVel[k] > vMin && this.tapCooldown[k] <= 0) {
          const vImp = this.tapVel[k];
          this.tapVel[k] = -0.45 * vImp;
          this.tapCooldown[k] = 0.16;
          this.triggerBellStrike(k, vImp, variant);
        } else if (Math.abs(this.tapVel[k]) <= vMin) {
          this.tapVel[k] *= -0.15;
          this.bellChokeSamples = Math.max(this.bellChokeSamples, Math.round(0.14 * sampleRate));
        }
      } else if (this.tapPsi[k] < -0.45) {
        this.tapPsi[k] = -0.45;
        this.tapVel[k] *= -0.3;
      }
    }
  }

  private initBirds(): void {
    for (let v = 0; v < this.birdPoolSize; v++) {
      this.birdVoices.push({
        active: false,
        draining: false,
        drainRemaining: 0,
        t: 0,
        dur: 0.5,
        x1: 0.05,
        y1: 0,
        x2: -0.04,
        y2: 0,
        gamma1: 7800,
        gamma2: 9600,
        alpha: -0.15,
        betaStart: -0.28,
        betaPeak: -0.31,
        betaEnd: -0.08,
        peakRatio: 0.25,
        eps: 0.014,
        eta: 0.24,
        gain: 0.2,
        breathAmt: 0.12,
        trachBuf: new Float32Array(256),
        trachWr: 0,
        trachDelay: 54,
        trachRefl: 0.62,
        trachLp: 0,
        oecSvf: this.makeSvf(),
        beakHp: this.makeSvf(),
        isoLp: this.makeSvf(),
        dopBuf: new Float32Array(4096),
        dopWr: 0,
        lastDelaySamp: 4,
        lastAtten: 1,
        x0: -8,
        vx: 12.2,
        y0: 26,
        z0: 18,
        rMin: 31.6,
        panStart: 0,
        panEnd: 0,
      });
    }
  }

  private triggerBirdCall(cfg: BirdCallMessage): void {
    let v = this.birdVoices[0];
    let foundIdle = false;
    for (let i = 0; i < this.birdPoolSize; i++) {
      if (!this.birdVoices[i].active) {
        v = this.birdVoices[i];
        foundIdle = true;
        break;
      }
    }
    if (!foundIdle) {
      let oldest = this.birdVoices[0];
      for (let i = 1; i < this.birdPoolSize; i++) {
        if (this.birdVoices[i].t > oldest.t) oldest = this.birdVoices[i];
      }
      v = oldest;
    }

    v.active = true;
    v.draining = false;
    v.drainRemaining = 0;
    v.t = 0;
    v.dur = Math.max(0.08, Math.min(1.6, cfg.dur ?? 0.45));
    v.x1 = 0.08;
    v.y1 = 0;
    v.x2 = -0.06;
    v.y2 = 0;
    v.gamma1 = Math.max(4200, Math.min(11500, cfg.gamma ?? 8200));
    v.gamma2 = v.gamma1 * (cfg.asym ?? 1.24);
    v.alpha = cfg.alpha ?? -0.15;
    v.betaStart = cfg.betaStart ?? -0.25;
    v.betaPeak = cfg.betaPeak ?? -0.305;
    v.betaEnd = cfg.betaEnd ?? -0.04;
    v.peakRatio = cfg.peakRatio ?? 0.24;
    v.eps = Math.min(0.028, Math.max(0, cfg.eps ?? 0.015));
    v.eta = cfg.eta ?? 0.25;
    v.gain = cfg.gain ?? 0.26;
    v.breathAmt = cfg.breathAmt ?? 0.14;

    const vtl = cfg.vtl ?? 0.205;
    v.trachDelay = Math.max(16, Math.min(200, Math.round(((2.0 * vtl) / 350.0) * sampleRate)));
    v.trachRefl = cfg.trachRefl ?? 0.62;
    v.trachBuf.fill(0);
    v.trachLp = 0;

    this.tuneSvf(v.oecSvf, cfg.oecFreq ?? 2350, cfg.oecQ ?? 2.4);
    this.tuneSvf(v.beakHp, cfg.beakHp ?? 1050, 0.707);
    this.tuneSvf(v.isoLp, cfg.isoLp ?? 5800, 0.6);

    v.dopBuf.fill(0);
    v.lastDelaySamp = 4.0;
    v.lastAtten = 1.0;
    v.vx = cfg.vx ?? 12.0;
    v.x0 = cfg.x0 ?? -v.vx * v.dur * 0.5;
    v.y0 = cfg.y0 ?? 26.0;
    v.z0 = cfg.z0 ?? 16.0;
    v.rMin = Math.sqrt(v.y0 * v.y0 + v.z0 * v.z0);
    v.panStart = cfg.panStart ?? -0.4;
    v.panEnd = cfg.panEnd ?? 0.4;
  }

  private computeBirdBeta(v: BirdVoice, u: number): number {
    let beta: number;
    if (u < v.peakRatio) {
      const p = u / Math.max(0.05, v.peakRatio);
      beta = v.betaStart + (v.betaPeak - v.betaStart) * Math.sin(p * Math.PI * 0.5);
    } else {
      const p = (u - v.peakRatio) / Math.max(0.05, 1.0 - v.peakRatio);
      beta = v.betaPeak + (v.betaEnd - v.betaPeak) * Math.pow(p, 1.15);
    }
    return Math.max(-0.325, Math.min(-0.004, beta));
  }

  private readHermiteDoppler(v: BirdVoice, delaySamp: number): number {
    const dInt = Math.floor(delaySamp);
    const frac = delaySamp - dInt;
    const i0 = (v.dopWr - dInt + 1 + 4096) & 4095;
    const i1 = (v.dopWr - dInt + 4096) & 4095;
    const i2 = (v.dopWr - dInt - 1 + 4096) & 4095;
    const i3 = (v.dopWr - dInt - 2 + 4096) & 4095;
    const y0 = v.dopBuf[i0];
    const y1s = v.dopBuf[i1];
    const y2s = v.dopBuf[i2];
    const y3 = v.dopBuf[i3];
    const c0 = y1s;
    const c1 = 0.5 * (y2s - y0);
    const c2 = y0 - 2.5 * y1s + 2.0 * y2s - 0.5 * y3;
    const c3 = 0.5 * (y3 - y0) + 1.5 * (y1s - y2s);
    return ((c3 * frac + c2) * frac + c1) * frac + c0;
  }

  /**
   * Renders a full quantum for one active Mindlin bird voice with block-rate beta/Doppler/panning
   * and click-free Doppler delay-line draining after u >= 1.0.
   */
  private renderBirdVoiceBlock(
    v: BirdVoice,
    n: number,
    dt: number,
    outL: Float32Array | undefined,
    outR: Float32Array | undefined,
    gateStart: number,
    gateStep: number,
  ): void {
    const uStart = Math.min(1.0, v.t / v.dur);
    const uEnd = Math.min(1.0, (v.t + n * dt) / v.dur);

    // Block-rate muscle tension beta & Doppler kinematics (linearly interpolated per sample)
    const beta0 = this.computeBirdBeta(v, uStart);
    const beta1 = this.computeBirdBeta(v, uEnd);
    const betaStep = (beta1 - beta0) / n;

    let delay0: number;
    let delayStep: number;
    let atten0: number;
    let attenStep: number;
    if (v.draining) {
      delay0 = v.lastDelaySamp;
      delayStep = 0;
      atten0 = v.lastAtten;
      attenStep = 0;
    } else {
      const xPos0 = v.x0 + v.vx * v.t;
      const xPos1 = v.x0 + v.vx * (v.t + n * dt);
      const rDist0 = Math.sqrt(xPos0 * xPos0 + v.y0 * v.y0 + v.z0 * v.z0);
      const rDist1 = Math.sqrt(xPos1 * xPos1 + v.y0 * v.y0 + v.z0 * v.z0);
      delay0 = Math.max(2.0, Math.min(3900.0, ((rDist0 - v.rMin) / 343.0) * sampleRate + 4.0));
      const delay1 = Math.max(
        2.0,
        Math.min(3900.0, ((rDist1 - v.rMin) / 343.0) * sampleRate + 4.0),
      );
      delayStep = (delay1 - delay0) / n;

      atten0 = v.rMin / Math.max(10.0, rDist0);
      const atten1 = v.rMin / Math.max(10.0, rDist1);
      attenStep = (atten1 - atten0) / n;
    }

    const panMid = v.panStart + (v.panEnd - v.panStart) * (0.5 * (uStart + uEnd));
    const th = (Math.max(-0.92, Math.min(0.92, panMid)) * 0.5 + 0.5) * 1.5707963;
    const panL = Math.cos(th);
    const panR = Math.sin(th);

    const g1 = v.gamma1;
    const g2 = v.gamma2;
    const substeps = Math.max(3, Math.ceil((Math.max(g1, g2) * dt) / 0.12));
    const h = dt / substeps;
    const halfH = 0.5 * h;
    const h6 = h / 6.0;
    const g1Sq = g1 * g1;
    const g2Sq = g2 * g2;
    const epsG1Sq = v.eps * g1Sq;
    const epsG2Sq = v.eps * g2Sq;
    const alpha = v.alpha;
    const trachBuf = v.trachBuf;
    const dopBuf = v.dopBuf;
    const trachLpAlpha = this.trachLpAlpha;

    let beta = beta0;
    let delaySamp = delay0;
    let atten = atten0;
    let gate = gateStart;

    for (let i = 0; i < n; i++) {
      let drySig = 0;

      if (!v.draining) {
        const u = v.t / v.dur;
        if (u >= 1.0) {
          v.draining = true;
          v.drainRemaining = Math.ceil(v.lastDelaySamp) + 8;
        } else {
          const env =
            u < 0.08
              ? u * 12.5
              : u < 0.72
                ? 1.0 - 0.21875 * (u - 0.08)
                : Math.pow(Math.max(0, (1.0 - u) * 3.5714286), 1.45);

          let x1 = v.x1;
          let y1 = v.y1;
          let x2 = v.x2;
          let y2 = v.y2;

          for (let s = 0; s < substeps; s++) {
            const x1Sq = x1 * x1;
            const x2Sq = x2 * x2;
            const dx1_1 = y1;
            const dy1_1 =
              (alpha + x1 * (beta + x1 - x1Sq)) * g1Sq - (x1Sq + x1) * g1 * y1 + epsG1Sq * x2;
            const dx2_1 = y2;
            const dy2_1 =
              (alpha + x2 * (beta + x2 - x2Sq)) * g2Sq - (x2Sq + x2) * g2 * y2 + epsG2Sq * x1;

            const tx1_2 = x1 + halfH * dx1_1;
            const ty1_2 = y1 + halfH * dy1_1;
            const tx2_2 = x2 + halfH * dx2_1;
            const ty2_2 = y2 + halfH * dy2_1;
            const tx1_2Sq = tx1_2 * tx1_2;
            const tx2_2Sq = tx2_2 * tx2_2;
            const dx1_2 = ty1_2;
            const dy1_2 =
              (alpha + tx1_2 * (beta + tx1_2 - tx1_2Sq)) * g1Sq -
              (tx1_2Sq + tx1_2) * g1 * ty1_2 +
              epsG1Sq * tx2_2;
            const dx2_2 = ty2_2;
            const dy2_2 =
              (alpha + tx2_2 * (beta + tx2_2 - tx2_2Sq)) * g2Sq -
              (tx2_2Sq + tx2_2) * g2 * ty2_2 +
              epsG2Sq * tx1_2;

            const tx1_3 = x1 + halfH * dx1_2;
            const ty1_3 = y1 + halfH * dy1_2;
            const tx2_3 = x2 + halfH * dx2_2;
            const ty2_3 = y2 + halfH * dy2_2;
            const tx1_3Sq = tx1_3 * tx1_3;
            const tx2_3Sq = tx2_3 * tx2_3;
            const dx1_3 = ty1_3;
            const dy1_3 =
              (alpha + tx1_3 * (beta + tx1_3 - tx1_3Sq)) * g1Sq -
              (tx1_3Sq + tx1_3) * g1 * ty1_3 +
              epsG1Sq * tx2_3;
            const dx2_3 = ty2_3;
            const dy2_3 =
              (alpha + tx2_3 * (beta + tx2_3 - tx2_3Sq)) * g2Sq -
              (tx2_3Sq + tx2_3) * g2 * ty2_3 +
              epsG2Sq * tx1_3;

            const tx1_4 = x1 + h * dx1_3;
            const ty1_4 = y1 + h * dy1_3;
            const tx2_4 = x2 + h * dx2_3;
            const ty2_4 = y2 + h * dy2_3;
            const tx1_4Sq = tx1_4 * tx1_4;
            const tx2_4Sq = tx2_4 * tx2_4;
            const dx1_4 = ty1_4;
            const dy1_4 =
              (alpha + tx1_4 * (beta + tx1_4 - tx1_4Sq)) * g1Sq -
              (tx1_4Sq + tx1_4) * g1 * ty1_4 +
              epsG1Sq * tx2_4;
            const dx2_4 = ty2_4;
            const dy2_4 =
              (alpha + tx2_4 * (beta + tx2_4 - tx2_4Sq)) * g2Sq -
              (tx2_4Sq + tx2_4) * g2 * ty2_4 +
              epsG2Sq * tx1_4;

            x1 += h6 * (dx1_1 + 2.0 * (dx1_2 + dx1_3) + dx1_4);
            y1 += h6 * (dy1_1 + 2.0 * (dy1_2 + dy1_3) + dy1_4);
            x2 += h6 * (dx2_1 + 2.0 * (dx2_2 + dx2_3) + dx2_4);
            y2 += h6 * (dy2_1 + 2.0 * (dy2_2 + dy2_3) + dy2_4);
          }

          if (!Number.isFinite(x1) || Math.abs(x1) > 3.0) {
            x1 = 0.05;
            y1 = 0;
          }
          if (!Number.isFinite(x2) || Math.abs(x2) > 3.0) {
            x2 = -0.05;
            y2 = 0;
          }
          v.x1 = x1;
          v.y1 = y1;
          v.x2 = x2;
          v.y2 = y2;

          const breath = (this.randE() * 2.0 - 1.0) * v.breathAmt;
          const uSrc = (x1 + 0.55 * x2 + v.eta * x1 * x2) * 0.48 + breath;

          const rdIdx = (v.trachWr - v.trachDelay + 256) & 255;
          const reflected = trachBuf[rdIdx];
          v.trachLp += trachLpAlpha * (reflected - v.trachLp);
          const piVal = uSrc - v.trachRefl * v.trachLp;
          trachBuf[v.trachWr] = piVal;
          const halfIdx = (v.trachWr - (v.trachDelay >> 1) + 256) & 255;
          const ptVal = (1.0 - v.trachRefl) * trachBuf[halfIdx];
          v.trachWr = (v.trachWr + 1) & 255;

          const oecOut = this.stepSvfBP(v.oecSvf, ptVal) * 0.72 + ptVal * 0.42;
          const beakOut = this.stepSvfHP(v.beakHp, oecOut);
          drySig = this.stepSvfLP(v.isoLp, beakOut) * env * v.gain * 3.2;
          v.t += dt;
        }
      }

      // Feed Doppler line (either drySig or 0 during tail drain)
      dopBuf[v.dopWr] = drySig;
      v.lastDelaySamp = delaySamp;
      v.lastAtten = atten;
      const dopOut = this.readHermiteDoppler(v, delaySamp) * atten * gate;
      v.dopWr = (v.dopWr + 1) & 4095;

      if (outL) outL[i] += dopOut * panL;
      if (outR) outR[i] += dopOut * panR;

      if (v.draining) {
        v.drainRemaining--;
        if (v.drainRemaining <= 0) {
          v.active = false;
          v.draining = false;
          break;
        }
      } else {
        beta += betaStep;
        delaySamp += delayStep;
        atten += attenStep;
      }

      gate += gateStep;
    }
  }

  process(
    _inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean {
    const outWind = outputs[0];
    const outGrav = outputs[1];
    const outBell = outputs[2];
    const outBird = outputs[3];

    const n = outWind && outWind[0] ? outWind[0].length : 128;
    const dt = 1.0 / sampleRate;
    const gateRate = dt / 0.045; // 45 ms smooth anti-click internal gate

    const windTarget = parameters.windEnabled[0] > 0.5 ? 1 : 0;
    const windI = parameters.windIntensity[0];
    const windVar = Math.round(parameters.windVariant[0]);
    const windDuck = parameters.windDuck[0];
    const gullPresenceDuck = parameters.gullPresenceDuck[0];

    const gravTarget = parameters.gravelEnabled[0] > 0.5 ? 1 : 0;
    const gravI = parameters.gravelIntensity[0];
    const gravVar = Math.round(parameters.gravelVariant[0]);
    const swashVel = parameters.swashVel[0];
    const swashDepth = parameters.swashDepth[0];
    const swashPhase = parameters.swashPhase[0];

    const bellTarget = parameters.bellEnabled[0] > 0.5 ? 1 : 0;
    const bellI = parameters.bellIntensity[0];
    const bellVar = Math.round(parameters.bellVariant[0]);
    const seaSwell = parameters.seaSwell[0];

    const birdsTarget = parameters.birdsEnabled[0] > 0.5 ? 1 : 0;

    const wL = outWind?.[0];
    const wR = outWind?.[1];
    const gL = outGrav?.[0];
    const gR = outGrav?.[1];
    const bL = outBell?.[0];
    const bR = outBell?.[1];
    const sL = outBird?.[0];
    const sR = outBird?.[1];

    // Sample-accurate off-thread event queue (bird cadences & bell strikes)
    if (this.pendingEvents.length > 0) {
      let writeIdx = 0;
      for (let i = 0; i < this.pendingEvents.length; i++) {
        const item = this.pendingEvents[i];
        if (
          (item.msg.type === 'birdCall' && birdsTarget === 0) ||
          (item.msg.type === 'bellStrike' && bellTarget === 0)
        ) {
          continue;
        }
        item.remSamples -= n;
        if (item.remSamples <= 0) {
          this.dispatchActorMessage(item.msg);
        } else {
          this.pendingEvents[writeIdx++] = item;
        }
      }
      this.pendingEvents.length = writeIdx;
    }

    // Zero bird output buffers before accumulating polyphonic voices
    if (sL) sL.fill(0);
    if (sR) sR.fill(0);

    const birdGateStart = this.birdGate;
    const birdGateEnd =
      birdsTarget > this.birdGate
        ? Math.min(1, this.birdGate + gateRate * n)
        : Math.max(0, this.birdGate - gateRate * n);
    const birdGateStep = (birdGateEnd - birdGateStart) / n;
    this.birdGate = birdGateEnd;

    if (birdGateStart > 0.0005 || birdGateEnd > 0.0005) {
      for (let v = 0; v < this.birdPoolSize; v++) {
        const bv = this.birdVoices[v];
        if (!bv.active) continue;
        this.renderBirdVoiceBlock(bv, n, dt, sL, sR, birdGateStart, birdGateStep);
      }
      if (sL) {
        for (let i = 0; i < n; i++) sL[i] = fastTanh(sL[i]);
      }
      if (sR) {
        for (let i = 0; i < n; i++) sR[i] = fastTanh(sR[i]);
      }
    } else if (birdsTarget < 0.5) {
      for (let v = 0; v < this.birdPoolSize; v++) {
        const bv = this.birdVoices[v];
        if (bv.active) {
          bv.active = false;
          bv.draining = false;
          bv.drainRemaining = 0;
        }
      }
    }

    // Hoist bell modal arrays and check if ringing bell has decayed below -120 dB so modes can sleep
    const mS1 = this.mS1;
    const mS2 = this.mS2;
    const mCos = this.mCos;
    const mSin = this.mSin;
    const mR = this.mR;
    const mRChoke = this.mRChoke;
    const mG = this.mG;
    const mTapW = this.mTapW;
    const nModes = this.nModes;
    if (this.bellModeActive && this.impIdx >= this.impLen && this.clankRem <= 0) {
      let maxEnergy = Math.abs(this.bellAirLp.ic1) + Math.abs(this.bellAirLp.ic2);
      for (let m = 0; m < nModes; m++) {
        const e = Math.abs(mS1[m]) + Math.abs(mS2[m]);
        if (e > maxEnergy) maxEnergy = e;
      }
      if (maxEnergy < 1e-6) {
        mS1.fill(0);
        mS2.fill(0);
        this.bellAirLp.ic1 = 0;
        this.bellAirLp.ic2 = 0;
        this.bellModeActive = false;
      }
    }
    const twoDt = 2.0 * dt;

    for (let i = 0; i < n; i++) {
      // Smooth per-sample anti-click gates
      if (windTarget > this.windGate) this.windGate = Math.min(1, this.windGate + gateRate);
      else if (windTarget < this.windGate) this.windGate = Math.max(0, this.windGate - gateRate);

      if (gravTarget > this.gravGate) this.gravGate = Math.min(1, this.gravGate + gateRate);
      else if (gravTarget < this.gravGate) this.gravGate = Math.max(0, this.gravGate - gateRate);

      if (bellTarget > this.bellGate) this.bellGate = Math.min(1, this.bellGate + gateRate);
      else if (bellTarget < this.bellGate) this.bellGate = Math.max(0, this.bellGate - gateRate);

      const windActive = this.windGate > 0.0005;
      const gravActive = this.gravGate > 0.0005;
      const bellActive = this.bellGate > 0.0005;

      // Unified 200 Hz Control-Rate Physics Bus
      if (this.ctrlCounter <= 0) {
        this.ctrlCounter = this.ctrlStep;
        this.simTime += this.ctrlDt;
        if (windActive) this.updateWindControl(windI, windVar);
        if (gravActive) {
          this.updateGravelControl(gravI, gravVar, swashVel, swashDepth, swashPhase);
        }
        if (bellActive) this.updateBellBuoyPhysics(bellI, bellVar, seaSwell);
      }
      this.ctrlCounter--;

      // Output 0: Coastal Wind
      if (windActive) {
        const nL = this.randL() * 2.0 - 1.0;
        const nR = this.randR() * 2.0 - 1.0;
        const nM = this.randE() * 2.0 - 1.0;

        const ambL =
          this.stepSvfBP(this.wAmbBpL, this.stepSvfHP(this.wAmbHpL, nL)) *
          this.wAmbGain *
          windDuck;
        const ambR =
          this.stepSvfBP(this.wAmbBpR, this.stepSvfHP(this.wAmbHpR, nR)) *
          this.wAmbGain *
          windDuck;

        let wireL = 0;
        let wireR = 0;
        if (this.wWire1Gain > 0.0005) {
          const w1 =
            (this.stepSvfBP(this.wire1F1, nM) +
              this.stepSvfBP(this.wire1F2, nM) * 0.316 +
              this.stepSvfBP(this.wire1F3, nM) * 0.77) *
            this.wWire1Gain;
          wireL += w1 * 0.89;
          wireR += w1 * 0.45;
        }
        if (this.wWire2Gain > 0.0005) {
          const w2 =
            (this.stepSvfBP(this.wire2F1, nL) +
              this.stepSvfBP(this.wire2F2, nL) * 0.316 +
              this.stepSvfBP(this.wire2F3, nL) * 0.77) *
            this.wWire2Gain;
          wireL += w2 * 0.48;
          wireR += w2 * 0.87;
        }

        let cavL = 0;
        let cavR = 0;
        if (this.wCavGain > 0.0005) {
          cavL = this.stepSvfBP(this.cavL2, this.stepSvfBP(this.cavL1, nL)) * this.wCavGain;
          cavR = this.stepSvfBP(this.cavR2, this.stepSvfBP(this.cavR1, nR)) * this.wCavGain;
        }

        let folL = 0;
        let folR = 0;
        if (this.wGrassGain > 0.0005 || this.wLeafGain > 0.0005) {
          folL =
            (this.stepSvfBP(this.grassL, nL) * this.wGrassGain +
              this.stepSvfBP(this.leafL, nL) * this.wLeafGain) *
            gullPresenceDuck;
          folR =
            (this.stepSvfBP(this.grassR, nR) * this.wGrassGain +
              this.stepSvfBP(this.leafR, nR) * this.wLeafGain) *
            gullPresenceDuck;
        }

        let tblL = 0;
        let tblR = 0;
        if (this.wTblGain > 0.001) {
          const tl = this.stepSvfLP(this.tblLpL, this.stepSvfHP(this.tblHpL, nL));
          const tr = this.stepSvfLP(this.tblLpR, this.stepSvfHP(this.tblHpR, nR));
          tblL = (tl + this.stepSvfBP(this.tblPkL, tl) * 0.75) * this.wTblGain * 0.48;
          tblR = (tr + this.stepSvfBP(this.tblPkR, tr) * 0.75) * this.wTblGain * 0.48;
        }

        if (wL) wL[i] = fastTanh(ambL + wireL + cavL + folL + tblL) * this.windGate;
        if (wR) wR[i] = fastTanh(ambR + wireR + cavR + folR + tblR) * this.windGate;
      } else {
        if (wL) wL[i] = 0;
        if (wR) wR[i] = 0;
      }

      // Output 1: Swash-Locked Shoreline Gravel
      if (gravActive && (this.gActiveGain > 0.002 || this.gPercolationGain > 0.002)) {
        let sumGL = 0;
        let sumGR = 0;
        const mDepth = (gravVar === 1 ? 0.38 : gravVar === 2 ? 0.34 : 0.28) * this.gModDepthScale;

        for (let k = 0; k < this.conanCount; k++) {
          if (this.gStoneTriggersActive) {
            this.cNext[k] -= dt;
            if (this.cNext[k] <= 0) {
              const wA = this.randn();
              const cA = 0.56 * this.cAmpState[k] + wA + 0.29 * this.cAmpPrevW[k];
              this.cAmpState[k] = Math.max(-2.5, Math.min(2.5, cA));
              this.cAmpPrevW[k] = wA;

              const wT = this.randn();
              const cT = 0.52 * this.cDtState[k] + wT + 0.29 * this.cDtPrevW[k];
              this.cDtState[k] = Math.max(-2.5, Math.min(2.5, cT));
              this.cDtPrevW[k] = wT;

              const S = this.gSizes[k];
              const muDt = (0.014 + S * 0.048) / (0.28 + this.gVel * 1.15 + gravI * 0.65);
              this.cNext[k] = Math.max(0.0025, muDt * (1.0 + 0.32 * this.cDtState[k]));

              const pLen = Math.max(
                4,
                Math.min(
                  34,
                  Math.round(
                    (0.00012 + S * 0.00034) * sampleRate * Math.pow(0.25 + this.gVel, -0.2),
                  ),
                ),
              );
              this.cPulseLen[k] = pLen;
              this.cPulseRem[k] = pLen;
              this.cPulseAmp[k] = Math.max(
                0.08,
                Math.min(1.4, (0.48 + 0.26 * this.cAmpState[k]) * (0.4 + this.gVel * 0.75)),
              );
            }
          }

          let force = 0;
          if (this.cPulseRem[k] > 0) {
            const pU = 1.0 - this.cPulseRem[k] / this.cPulseLen[k];
            const pPhase = pU * 2.0 - 1.0; // maps [0, 1] -> [-1, 1] half-turns; cos(2pi*pU) = -cos(pi*pPhase)
            force =
              this.cPulseAmp[k] *
              0.5 *
              (1.0 + fastCosHalfTurn(pPhase)) *
              (this.randE() < 0.5 ? 1.0 : -1.0);
            this.cPulseRem[k]--;
          }

          const vm = (3.0 * Math.max(0.06, this.gVel)) / Math.max(0.18, this.gSizes[k]);
          let mPh = this.cModPhase[k] + twoDt * vm;
          if (mPh >= 1.0) mPh -= 2.0;
          this.cModPhase[k] = mPh;
          const am = 1.0 + mDepth * fastCosHalfTurn(mPh);

          const stoneSig =
            (this.stepSvfBP(this.cResA[k], force) * 0.72 +
              this.stepSvfBP(this.cResB[k], force) * 0.52) *
            am;
          sumGL += stoneSig * this.cPanL[k];
          sumGR += stoneSig * this.cPanR[k];
        }

        const saltProb = this.gStoneTriggersActive
          ? Math.min(0.12, this.shakeEnergy * (gravVar === 2 ? 0.04 : 0.14))
          : 0;
        if (saltProb > 0 && this.randL() < saltProb) {
          this.soundLevelL += this.shakeEnergy * (0.4 + 0.6 * this.randL());
        }
        if (saltProb > 0 && this.randR() < saltProb) {
          this.soundLevelR += this.shakeEnergy * (0.4 + 0.6 * this.randR());
        }
        this.soundLevelL *= this.soundLevelDecay;
        this.soundLevelR *= this.soundLevelDecay;
        const phL = this.stepSvfBP(this.phismL, (this.randL() * 2.0 - 1.0) * this.soundLevelL) * 0.34;
        const phR = this.stepSvfBP(this.phismR, (this.randR() * 2.0 - 1.0) * this.soundLevelR) * 0.34;

        let percOutL = 0;
        let percOutR = 0;
        if (this.gPercolationGain > 0.002) {
          const trigL = this.randL() < 0.018 ? (this.randL() * 2.0 - 1.0) * 0.75 : 0;
          const trigR = this.randR() < 0.018 ? (this.randR() * 2.0 - 1.0) * 0.75 : 0;
          percOutL = this.stepSvfBP(this.percL, trigL) * this.gPercolationGain;
          percOutR = this.stepSvfBP(this.percR, trigR) * this.gPercolationGain;
        }

        const outGL =
          this.stepSvfHP(this.gravHpL, this.stepSvfLP(this.gravExpLpL, sumGL + phL)) *
            this.gActiveGain *
            1.15 +
          percOutL;
        const outGR =
          this.stepSvfHP(this.gravHpR, this.stepSvfLP(this.gravExpLpR, sumGR + phR)) *
            this.gActiveGain *
            1.15 +
          percOutR;
        if (gL) gL[i] = fastTanh(outGL) * this.gravGate;
        if (gR) gR[i] = fastTanh(outGR) * this.gravGate;
      } else {
        if (gL) gL[i] = 0;
        if (gR) gR[i] = 0;
      }

      // Output 2: Cast-Bronze Harbor Bell Buoy (sleeps at ~0 CPU between strikes once decayed < -120 dB)
      if (bellActive) {
        if (this.bellModeActive) {
          let xImp = 0;
          if (this.impIdx < this.impLen) {
            xImp = Math.sin((Math.PI * (this.impIdx + 0.5)) / this.impLen) * this.impAmp;
            this.impIdx++;
          }

          let clank = 0;
          if (this.clankRem > 0) {
            clank = this.stepSvfBP(this.clankBp, (this.randE() * 2.0 - 1.0) * this.clankAmp);
            this.clankRem--;
            this.clankAmp *= this.clankDecay;
          }

          const isChoked = this.bellChokeSamples > 0;
          if (isChoked) this.bellChokeSamples--;
          const rArr = isChoked ? mRChoke : mR;

          let bellSum = clank;
          if (xImp !== 0) {
            for (let m = 0; m < nModes; m++) {
              const r = rArr[m];
              const s1 = mS1[m];
              const s2 = mS2[m];
              const c = mCos[m];
              const sn = mSin[m];
              const ns1 = r * (s1 * c - s2 * sn) + mTapW[m] * xImp;
              const ns2 = r * (s1 * sn + s2 * c);
              mS1[m] = ns1;
              mS2[m] = ns2;
              bellSum += ns1 * mG[m];
            }
          } else {
            for (let m = 0; m < nModes; m++) {
              const r = rArr[m];
              const s1 = mS1[m];
              const s2 = mS2[m];
              const c = mCos[m];
              const sn = mSin[m];
              const ns1 = r * (s1 * c - s2 * sn);
              const ns2 = r * (s1 * sn + s2 * c);
              mS1[m] = ns1;
              mS2[m] = ns2;
              bellSum += ns1 * mG[m];
            }
          }

          const bellOut = fastTanh(this.stepSvfLP(this.bellAirLp, bellSum) * 1.35) * this.bellGate;
          if (bL) bL[i] = bellOut * this.bellPanL;
          if (bR) bR[i] = bellOut * this.bellPanR;
        } else {
          if (bL) bL[i] = 0;
          if (bR) bR[i] = 0;
        }
      } else {
        if (bellTarget < 0.5 && !this.bellStateResetDone) {
          this.resetBellResonators();
        }
        if (bL) bL[i] = 0;
        if (bR) bR[i] = 0;
      }
    }

    return true;
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('littoral-actors-processor', LittoralActorsProcessor);
}
